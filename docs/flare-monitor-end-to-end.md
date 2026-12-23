# Flare Monitor: end-to-end guide

How flare detection works from WoodMac's thermal cameras to the web page, what runs where (your
desktop or Radix), which tables and secrets each part uses, and the step-by-step routine for
collecting images, labelling them, checking the rule, and pushing the result live.

Facts below come from the code on the `flaring-scraper/cheyenne` branch and from the live
Databricks tables as of 1 Dec 2026. Anything I could not verify is marked **(unverified)**.

---

## 1. The big picture

The system is three separate loops. Each one is drawn on its own below, because mixing them in one
picture hides the flow. They connect at only two points: the **token** (token loop to production
loop) and the **`FLARE_CAMERAS` setting** (calibration loop to production loop).

### 1.1 Production loop: how a frame reaches the web page (runs on Radix, every 5 minutes)

```mermaid
flowchart TB
    CFG["radixconfig.yaml<br/>FLARE_CAMERAS<br/>(which cameras, how to read each)"]
    TOK[("flare_api_token<br/>(login token)")]
    POD["flare-collector pod<br/>on Radix"]
    API["WoodMac camera API<br/>(lists frames, signed links)"]
    DB[("Databricks tables<br/>flare_observations<br/>flare_camera_state<br/>flare_events")]
    BACK["Backend API<br/>/api/v1/flare-monitor/overview"]
    PAGE["Web page<br/>/flare_monitor"]

    CFG -->|"0. camera list and thresholds<br/>(read once at startup)"| POD
    TOK -->|"1. read the token"| POD
    POD -->|"2. ask for new frames"| API
    API -->|"3. frame list + JPEGs"| POD
    POD -->|"4. classify, then write rows"| DB
    DB -->|"5. read"| BACK
    BACK -->|"6. JSON"| PAGE
```

#### Step-by-step walk-through of diagram 1.1

Follow one frame from the camera to the web page. The example uses Cove Point (camera `1093`).
Arrow numbers on the diagram map to these steps as: 0 is step 0, 1 is step 1, 2 and 3 are steps 2
and 3, 4 covers steps 4 to 6, and 5 and 6 are steps 7 and 8.

**Step 0. Startup (once, when the pod starts)**

- Code: `run_api()` in `collector/api_worker.py`, then `FlareProcessor.start()`.
- It reads its settings from the pod's environment: `FLARE_CAMERAS`, `FLARE_SOURCE=api`,
  `FLARE_IMAGE_TIMEZONE`, and so on. These come from the `variables:` block in
  `radixconfig.yaml`, so changing them means a redeploy.
- It creates the four Databricks tables if they do not exist yet.
- It reads `flare_camera_state`, so every camera resumes with its old state (on, off or unknown)
  and its newest image time.
- It reads the image times of the last 12 hours from `flare_observations`, so it knows which
  frames it already stored and does not store them twice.
- If Databricks cannot be reached here, the pod stops and Radix restarts it.

**Step 1. Load the login token (every cycle)**

- Code: `ApiCollector._token()`.
- It reads the single row `id = 'woodmac'` from `flare_api_token`.
- It skips the whole cycle, with a log warning, if there is no row, if the token has expired (or
  expires within 2 minutes), or if WoodMac already rejected this token with a 401 or 403.
- Nothing resumes until your desktop publishes a fresh token (diagram 1.2).

**Step 2. Ask WoodMac what is new**

- `GET /cameras` returns every camera with its API id, its name, and a reference image URL
  containing `camera_<number>`. That number is the "file id" used in image file names. The list
  is cached for 1 hour.
- Each key in `FLARE_CAMERAS` is matched to an API camera by file id, or else by the exact
  `plant` name. If neither matches, the log says "not in WoodMac's camera list".
- For each camera it picks a start time. A camera that already has a stored state starts 10
  minutes before its newest stored image (but never more than 96 hours back). A camera with no
  state starts 1 hour back.
- It then calls `GET /cameras/{api id}/images?minTimestamp=<start>`. One answer covers at most 24
  hours, so after a long gap the pod walks forward in 12-hour windows and processes each one before
  asking for the next.

**Step 3. Download the frames**

- The answer is a list of frames. Each has a signed download link and a file name such as
  `1093_20261201_150001.jpg` (camera 1093, 1 Dec 2026, 15:00:01).
- The time in the name is New York wall-clock time. The pod converts it to UTC, so this example is
  20:00:01 UTC.
- Frames it has already stored are skipped. The rest are downloaded 8 at a time. The links are
  signed, so no token is needed for the download.
- A failed download is logged and tried again next cycle, because nothing was stored for it.

**Step 4. Classify each frame and track the state**

- Frames are processed oldest first. A frame whose bytes are identical to the previous frame of the
  same camera is skipped.
- The image is cropped to the camera's region and read with that camera's mode:
  - `blob` counts hot pixels in the region.
  - `glow` measures the region's average brightness. In the example, a brightness of 124.1 is at
    or above Cove Point's `glow_flare` level of 122.9, so the label is **flare**.
  - The result is a label (flare, no flare or uncertain), a usable flag and a score.
- The JPEG is saved under `/tmp/flare_images/1093/` and deleted after 6 hours (the pod's disk is
  ephemeral).
- The label goes into that camera's counter. Two flare frames in a row switch the camera **on**,
  three no-flare frames in a row switch it **off**, three unusable frames make it **unknown**.
  An uncertain frame resets the counts and changes nothing.
- A frame older than the camera's newest one is stored but never moves the state backwards.
- When the state changes, an event is created (an `alert` event if it is a real on/off change).

**Step 5. Write the results to Databricks**

- `flush()` writes three things in this order:
  1. one row per frame into `flare_observations` (`MERGE`, skipping any camera and time already
     there, in chunks of 50);
  2. the current state of each camera that changed into `flare_camera_state`;
  3. any events into `flare_events`.
- If the observation write fails, the pod forgets those frames and reads them again next cycle. If
  the state or event write fails, they are kept in memory and retried.

**Step 6. Housekeeping, then wait**

- `check_missing()`: any camera with no new image for 30 minutes goes to **unknown**. A missing
  image is never treated as "off".
- Old cached JPEGs are purged, then the pod sleeps `FLARE_POLL_SECONDS` (300 s) and starts again at
  step 1.

**Step 7. The backend answers the page**

- The page calls `GET /api/v1/flare-monitor/overview?hours=6`.
- The service reads `flare_camera_state` (one row per camera), `flare_observations` for the last 6
  hours (1 to 24 allowed), and the latest 50 rows of `flare_events`.
- It applies one extra rule: a camera with no image in the last 30 minutes is shown as **unknown**
  and marked stale, even if the table says "on". A crashed collector can therefore never leave a
  false "on".

**Step 8. The page draws it**

- `FlareMonitorPage` asks again every 60 seconds.
- It shows one card per camera: a badge for the state (on, off or unknown), "since <time>", and
  "Last image <time> (N min ago)". Under it is a timeline of the last 6 hours of labels. A list of
  recent changes sits below the cards.
- "Unknown" has its own amber badge and never means "off". If the camera has no recent image the
  card says so and suggests the collector may be stopped or signed out of WoodMac.

If nothing shows up on the page, find the first step above that did not happen: no token (step 1),
camera not matched (step 2), downloads failing (step 3), every frame uncertain (step 4), or a
Databricks error (step 5).

### 1.2 Token loop: how the pod gets its login (runs on your desktop, every 4 hours)

```mermaid
flowchart TB
    PROF[("Edge profile<br/>woodmac_edge_profile<br/>(Equinor SSO session)")]
    TASK["Scheduled task<br/>FlareMonitor-PublishToken<br/>at log-on + every 4 h"]
    WM["WoodMac website<br/>(signs in via Equinor SSO)"]
    TOK[("flare_api_token<br/>valid 24 h")]
    POD["flare-collector pod"]

    PROF -->|"1. open headless Edge"| TASK
    TASK -->|"2. sign in, copy the token"| WM
    TASK -->|"3. save token"| TOK
    TOK -->|"4. pod reads it each cycle"| POD
```

#### Step-by-step walk-through of diagram 1.2

This is the only place Equinor SSO is used. If the desktop is off for about a day the token expires
and the pod stops getting frames.

**Step 1. Windows starts the job**

- Task Scheduler runs `uv run --group collector python -m
  app.features.flare_monitor.collector.publish_token` from the `backend` folder: at log-on, and
  every 4 hours after that.
- It only runs while you are signed in to Windows. If a run was missed (the machine was off), it
  starts as soon as the machine is back. Only one copy runs at a time, and it is stopped after 10
  minutes.
- Check it with `Get-ScheduledTaskInfo FlareMonitor-PublishToken` (last run time and result).

**Step 2. Sign in to WoodMac and copy the token**

- The job opens Edge, hidden, using the saved profile folder `woodmac_edge_profile`
  (`FLARE_BROWSER_PROFILE`, channel `msedge`) and loads the WoodMac Images page.
- If WoodMac redirects to a sign-in page it types `FLARE_SSO_USERNAME`, and Equinor single sign-on
  completes by itself because this is a managed device. It waits up to about 60 seconds.
- It marks the page's cached token as expired. That forces the page to fetch a fresh one.
- It reloads the page, catches the first request the page sends to `api.genscape.com`, and reads
  the `Authorization: Bearer ...` header. That string is the token.
- It closes Edge cleanly, which saves the renewed login back into the profile.

**Step 3. Save the token in Databricks**

- It reads the expiry time from inside the token (24 hours ahead).
- It writes one row to `flare_api_token`: the token, `expires_at`, the time and your Windows user
  name. The row is replaced each run, so the table always has exactly one row.
- The log shows the expiry time and never the token. It warns if less than 12 hours are left.

**Step 4. The pod picks it up**

- The pod loads this row at the start of every cycle (step 1 of diagram 1.1), so it uses the new
  token within 5 minutes of a refresh.
- Because the token lives 24 hours and is replaced every 4, the pod normally has between 20 and 24
  hours of margin. The real limit is: the pod keeps working until 24 hours after the last
  successful run.

**What can go wrong**

| Symptom | Cause | Fix |
|---|---|---|
| Task result is not 0 | Edge profile open in another window, or profile signed out | Close all Edge windows using that profile, or open WoodMac once by hand in it |
| Pod log says token expired | Desktop was off or signed out for about a day | Sign in; the task runs at log-on; the pod then backfills up to 96 hours |
| Pod log says token rejected | WoodMac invalidated the token | Run `Start-ScheduledTask -TaskName FlareMonitor-PublishToken` |
| Stored `expires_at` is old | Task not running | Check the task exists and was last run recently |

### 1.3 Calibration loop: how a camera gets tuned (runs on your desktop, when you choose)

```mermaid
flowchart TB
    WM["WoodMac<br/>(browser sign-in)"]
    IMG[("woodmac_images/<br/>camera folders of JPEGs")]
    LAB["Labelling tool<br/>127.0.0.1:8765"]
    LBL[("flare_labels.json<br/>labels + drawn regions")]
    ENV[(".env<br/>FLARE_CAMERAS")]
    REP["Report command<br/>suggests a new FLARE_CAMERAS"]
    CFG["radixconfig.yaml<br/>FLARE_CAMERAS"]
    POD["flare-collector pod<br/>(production loop)"]

    WM -->|"1. collect: fetch_images"| IMG
    IMG -->|"2. label F / N and draw regions"| LAB
    LAB --> LBL
    LBL -->|"3. run report"| REP
    ENV -->|"current setting"| REP
    REP -->|"4. paste into both"| CFG
    REP -->|"4. paste into both"| ENV
    CFG -->|"5. push, merge, redeploy"| POD
```

#### Step-by-step walk-through of diagram 1.3

Run this for one camera at a time, starting with the ones that are untuned or wrong.

**Step 1. Collect images (`fetch_images`)**

- Command, from `backend`: `uv run --group collector python -m
  app.features.flare_monitor.collector.fetch_images --hours 12`.
- It signs in the same way as the token job (Edge profile, Equinor SSO) and makes the WoodMac
  dashboard show exactly the cameras in `FLARE_CAMERAS`. Any other camera on your dashboard is
  cleared.
- It asks the page for the last `--hours` of frames (12 by default), waits until no new images
  arrive (at most 300 seconds), and saves each new JPEG to
  `woodmac_images/<camera id>/<camera>_<date>_<time>.jpg`.
- It only keeps cameras listed in `FLARE_CAMERAS`, skips files that already exist, and does not
  touch Databricks or classify anything.
- A camera publishes a frame about every 5 to 7 minutes, so 12 hours gives roughly 140 images per
  camera. Run it again later (or leave a local collector running) to gather more, such as a stretch
  where the flare is off.

**Step 2. Label the images (labelling tool)**

- Command: `uv run --group collector python -m app.features.flare_monitor.labelling serve`, then
  open http://127.0.0.1:8765. It listens on your machine only.
- It scans `woodmac_images` for camera images of the cameras in `FLARE_CAMERAS`.
- For each camera:
  - drag a box over the flare (blob) or the glowing stack (glow): this is the camera's region;
  - press **F** for flare, **N** for no flare, **U** for unsure, **X** for obstructed or unusable;
  - arrow keys move between images, Backspace clears a label.
- Every click is saved straight away into `flare_labels.json` (labels keyed by `camera/file name`
  and one region per camera).
- Aim for about 30 or more labels of each kind per camera. A camera with only "flare" labels cannot
  be tuned.

**Step 3. Run the report**

- Command: `uv run --group collector python -m app.features.flare_monitor.labelling report`.
  It takes a couple of minutes and writes nothing.
- It starts from the cameras in your `.env` `FLARE_CAMERAS`, adds the regions you drew, and scores
  the current rule against your labels (flare, no flare and unusable count; unsure is ignored).
- For a camera with both flare and no-flare labels it searches for better settings:
  - blob: `hot_delta` 30 to 150 and `min_pixels` 10 to 800;
  - glow: brightness levels placed between your flare and no-flare images.
  Glow is suggested only if it is clearly better than blob.
- It prints one line per camera (agreement, missed flares, false flares, uncertain) and then one
  complete `FLARE_CAMERAS` JSON, ready to paste.

**Step 4. Apply the suggestion**

- Paste the JSON as `FLARE_CAMERAS=...` in `.env` and as `FLARE_CAMERAS: '...'` in
  `radixconfig.yaml`. Keep the two identical, and update the README example.
- Run the report again. Agreement should now match the "Best" figure it printed.
- The pod ignores `flare_labels.json`. Only this pasted value reaches production.

**Step 5. Push and redeploy**

- Commit and push `radixconfig.yaml`, `README.md` and `flare_labels.json` (images and `.env` stay
  local), open a pull request and merge it to main.
- Radix rebuilds the collector and restarts the pod. At startup (step 0 of diagram 1.1) the pod
  loads the new `FLARE_CAMERAS`.
- From then on, new frames use the new settings and the new rows show `classifier_version`
  `thermal-3`. Rows already stored keep their old labels.
- Stop any local collector first, because it writes to the same tables as the pod.

**What the loop touches.** This loop never talks to Databricks and never touches the pod.
Redeploying with the new
`FLARE_CAMERAS` value is the only thing that carries your work into production. An optional local
collector can also fill `woodmac_images/`, but it writes to the same Databricks tables as the pod,
so do not run both at once.

| Loop | Purpose | Runs where | Output |
|---|---|---|---|
| **Production loop** | Detect flares continuously and feed the web page | Radix pod `flare-collector` | Rows in Databricks |
| **Token loop** | Keep a valid WoodMac login token available to the pod | Your desktop, Windows scheduled task | One row in `flare_api_token` |
| **Calibration loop** | Teach the rule what "flare" and "no flare" look like for each camera | Your desktop only | `flare_labels.json`, then a new `FLARE_CAMERAS` value |

---

## 2. The classifier is a rule, not a trained model

`ThermalBlobClassifier` (`collector/classifier.py`, version tag `thermal-3`) looks at one image at
a time and returns `flare`, `no_flare` or `uncertain`, plus a `usable` flag. "Training" means
choosing, per camera, a **region** and **thresholds** from your labels.

| Mode | When to use | What it measures | Config keys |
|---|---|---|---|
| `blob` (default) | A visible flame above a tower | Count of pixels in the region that are `hot_delta` grey levels above the whole image's median. `>= min_pixels` is flare, `<= max_clear_pixels` is no flare, between is uncertain | `roi`, `hot_delta` (90), `min_pixels` (100), `max_clear_pixels` (10) |
| `glow` | A stack with no flame that goes white when hot and grey when cool (for example Cove Point) | Mean brightness of the region. `>= glow_flare` is flare, `<= glow_clear` is no flare, between is uncertain | `roi`, `mode: "glow"`, `glow_clear`, `glow_flare` |

Details that matter:

- A `glow` camera without both levels set returns `uncertain` for every image (it still stores the
  region brightness in `peak_delta`).
- `usable=false` means a blocked lens or lost signal (flat image, or more than 90% clipped
  pixels), or a frame with no structure at all (fog, ice or a blank camera: no pixel stands more
  than 25 grey levels from the average around it, after a light blur, `MIN_LOCAL_CONTRAST`). Unusable images never
  count as "off". After three in a row the camera is Unknown.
- In glow mode the existing columns are reused: `peak_delta` = region mean brightness, `score` =
  position between the two levels, `hot_pixels` = 0.
- `roi` is `[left, top, right, bottom]` as fractions of the image. Keep stacks that glow all the
  time out of a blob region.

### From one image to an on/off state

`CameraTracker` (`collector/state.py`) applies hysteresis, so one odd frame cannot flip a plant:

| Event | Needs | Result |
|---|---|---|
| Flare on | 2 consecutive `flare` images (`FLARE_FLARE_REQUIRED`) | state `on` |
| Flare off | 3 consecutive `no_flare` images (`FLARE_CLEAR_REQUIRED`) | state `off` |
| Obstructed | 3 consecutive unusable images (`FLARE_UNUSABLE_REQUIRED`) | state `unknown` |
| Feed stopped | no new image for 30 min (`FLARE_MISSING_MINUTES`) | state `unknown` |
| `uncertain` image | any | resets both streaks, state unchanged |

"Missing" is always `unknown`, never `off`. An `alert` event is recorded only for real on/off
changes (not for going to or coming back from `unknown`).

---

## 3. The production collector (deployed on Radix)

Component `flare-collector` in `radixconfig.yaml`, image `backend/Dockerfile.collector`
(Playwright base image, non-root user 1001), 1 replica, command
`python -m app.features.flare_monitor.collector`.

### What it does every cycle (`FLARE_POLL_SECONDS`, default 300 s = 5 min)

```mermaid
sequenceDiagram
    participant C as flare-collector (API mode)
    participant T as flare_api_token
    participant A as WoodMac camera API
    participant B as Image blob storage
    participant D as flare_* tables

    C->>T: load token (id = 'woodmac')
    Note over C: skip the cycle if missing, expired,<br/>or already rejected (401/403)
    C->>A: GET /cameras (cached 1 h)
    Note over C: map each FLARE_CAMERAS id to an API camera<br/>(by file id, else by exact plant name)
    loop each tracked camera, in 12 h windows
        C->>A: GET /cameras/{id}/images?minTimestamp=...
        A-->>C: frames with signed URLs (at most 24 h per request)
        C->>B: download new frames (8 in parallel, no token needed)
    end
    C->>C: classify each frame, update trackers
    C->>D: MERGE observations (dedupe on camera_id + image_ts)
    C->>D: MERGE camera state, events
    C->>C: write jpg to FLARE_CACHE_DIR, purge older than FLARE_CACHE_HOURS
```

#### Step-by-step walk-through of the sequence diagram

This is the same cycle as diagram 1.1, read as a conversation between the parts. The arrows, in the
order they are drawn:

1. **`C -> T` load token.** The pod reads the `woodmac` row of `flare_api_token`.
2. **Skip rule.** If the token is missing, expired or already rejected, the pod does nothing this
   cycle and waits 5 minutes.
3. **`C -> A` `GET /cameras`.** It fetches the camera list, at most once an hour.
4. **Mapping.** Each `FLARE_CAMERAS` id is matched to an API camera, by file id or else by name.
   Unmatched cameras are logged and skipped.
5. **Loop: one 12-hour window at a time.** The window starts at the oldest start time of any
   camera. For each camera the pod asks `GET /cameras/{id}/images?minTimestamp=...` from the later
   of its own start time and the window start. Because one answer can hold up to 24 hours, the
   windows overlap, and the "already stored" check removes the repeats.
6. **`A -> C` frames with signed URLs.** The answer lists each frame's file name and a download
   link.
7. **`C -> B` download.** New frames are fetched 8 at a time. The pod then moves the window on by
   12 hours and repeats, until it reaches the present. After a weekend this loop runs several
   times, and each window is fully processed (steps 8 to 10) before the next is requested.
8. **`C -> C` classify.** Frames are sorted oldest first and read with the camera's region and
   mode. Each label is fed into the camera's counter to decide on, off or unknown.
9. **`C -> D` observations.** One row per new frame is inserted, skipping any camera and time
   already there.
10. **`C -> D` state and events.** The current state of each changed camera is updated, and an event
    row is added for each state change.
11. **`C -> C` cache.** The JPEGs are written to the cache folder, and anything older than
    `FLARE_CACHE_HOURS` (6 on Radix) is deleted.

A normal cycle, with nothing missed, has one window and a handful of new frames per camera. A cycle
after a long gap is the same sequence repeated.

- **Where it starts reading from** (`ApiCollector._since`): for a camera that already has a state
  row, from 10 minutes before its newest stored image (never further back than
  `FLARE_BACKFILL_HOURS` = 96 h); for a **brand-new camera** (no state row yet) only
  `FLARE_HOURS_BACK` = 1 hour. So after a weekend gap an existing camera backfills up to 4 days,
  but a camera you just added starts with one hour of history.
- **Dedupe**: observations are inserted with `MERGE ... WHEN NOT MATCHED` on
  `(camera_id, image_ts)`, so re-reading frames is safe. A frame whose bytes are identical to the
  previous one for the camera is skipped.
- **Retries**: if a Databricks write fails, observations are re-read next cycle; state writes and
  events are kept in memory and retried.
- **Config is read once at startup.** Changing `FLARE_CAMERAS` needs a redeploy or restart.

### Browser mode (the other `FLARE_SOURCE`)

`FLARE_SOURCE=browser` (the default if the variable is unset, and what `python -m ...collector`
does locally unless you set `api`) drives a real Chromium/Edge instead of calling the API:

1. Sign in (see section 5).
2. `limit_history`: rewrites the page's `minTimestamp` request to `FLARE_HOURS_BACK` hours (the
   page's own "Hours Back" setting does not persist).
3. `ensure_cameras`: makes the **WoodMac dashboard** show exactly the cameras in `FLARE_CAMERAS`
   (matching by exact `plant` name). Any other camera on the dashboard is cleared first (WoodMac
   allows at most 24). This changes your WoodMac dashboard.
4. Reload the map, wait `FLARE_SETTLE_SECONDS` (30 s), capture every image response from the
   image host, classify and write exactly as above.

Browser mode cannot work on Radix, because WoodMac redirects Equinor staff to Equinor SSO, which
only completes silently on an Entra-joined device. That is why Radix uses API mode.

---

## 4. The token loop (why your desktop matters)

```mermaid
flowchart TD
    A["Scheduled task FlareMonitor-PublishToken<br/>(at log-on + every 4 h, runs only while you are signed in)"]
    B["publish_token.py<br/>opens woodmac_edge_profile in Edge (headless)"]
    C["Equinor SSO completes silently<br/>(FLARE_SSO_USERNAME types the email if signed out)"]
    D["Page cached token marked expired (expiresAt=0)<br/>so the page fetches a fresh one"]
    E["Read Authorization: Bearer ... from the page's<br/>request to api.genscape.com"]
    F["MERGE into flare_api_token<br/>access_token, expires_at, updated_by"]
    G["Radix collector reads the row each cycle"]
    A --> B --> C --> D --> E --> F --> G
```

#### Step-by-step walk-through of the token flowchart

This is the code-level version of diagram 1.2. Each letter is a box in the diagram above.

- **A. Scheduled task.** Windows Task Scheduler starts `publish_token` in `backend/`. Triggers: at
  your log-on, and every 4 hours (`-EveryHours 4`, set when you ran
  `scripts\register-flare-token-task.ps1`). Run level is "limited" and it only runs while you are
  signed in, because the sign-in uses your device.
- **B. Open the profile.** `publish()` calls `sign_in()`, which tries the browser profile first:
  `launch_persistent_context` on `FLARE_BROWSER_PROFILE` with `FLARE_BROWSER_CHANNEL` (`msedge`),
  headless. If the profile folder is open in another Edge window this step fails and the next
  options (service account, saved session) are tried, which normally do not work for Equinor
  staff.
- **C. Single sign-on.** It loads the WoodMac Images page. If it lands on a sign-in page it types
  `FLARE_SSO_USERNAME`, then polls every 3 seconds for up to 60 seconds until the browser is back on
  the WoodMac map. A prompt that needs a person (for example MFA) shows up here as "the browser
  profile is signed out".
- **D. Force a fresh token.** The WoodMac page keeps its token in local storage and reuses it until
  it is nearly expired. `capture_token()` sets that entry's `expiresAt` to 0 so the page refreshes
  the token with its own login (Auth0) as it loads.
- **E. Read the token.** It reloads the page and waits (up to 60 seconds) for the first request to
  `api.genscape.com`, then reads that request's `Authorization` header and checks the scheme is
  `Bearer`.
- **F. Save.** It closes Edge cleanly (so the renewed login is written into the profile), reads the
  expiry from the token's `exp` field, makes sure the tables exist, and `MERGE`s the row into
  `flare_api_token`. It logs the expiry time and hours remaining, and warns below 12 hours.
- **G. The pod reads it.** On the next cycle (within 5 minutes) `ApiCollector._token()` loads the
  row and uses it for the WoodMac API calls.

How to check each box: **A** with `Get-ScheduledTaskInfo FlareMonitor-PublishToken`; **F** with
`SELECT expires_at, updated_at, updated_by FROM ...flare_api_token`; **G** in the pod log (no
"expired" or "rejected" warnings).

- The token is a **24-hour** Auth0 access token (scope `genscape:api:key`). The task refreshes
  it every 4 hours, so the stored token normally has 20 to 24 hours left. It warns if less than
  12 hours remain.
- `publish_token` prints only the expiry, never the token.
- **It needs your desktop on and signed in to Windows.** If the machine is off for more than
  about 24 hours (a weekend), the token expires, the pod logs a warning and skips cycles, and the
  cameras go `unknown` after 30 minutes. When you sign in again the task runs at log-on
  (`StartWhenAvailable`), and the collector backfills up to 96 hours.
- The Edge profile folder cannot be open in another Edge window while the task runs.
- The scheduled task was registered with `scripts\register-flare-token-task.ps1`. Its last run
  and the stored expiry can be checked with `Get-ScheduledTaskInfo FlareMonitor-PublishToken`
  and `SELECT expires_at FROM ...flare_api_token`.
- The `flare_api_token` table holds a live credential. Restrict who can read it.
- Removing this dependency needs a WoodMac API key or a non-SSO service login from WoodMac.

---

## 5. Where every login comes from

| Credential | Used by | Where it comes from | Lifetime |
|---|---|---|---|
| **WoodMac Bearer token** | Radix collector (API mode) | Row `id='woodmac'` in `flare_api_token`, written by the desktop scheduled task. Override for testing: `WOODMAC_ACCESS_TOKEN` | 24 h |
| **Equinor SSO session** | `publish_token`, browser-mode collector, `fetch_images` | The Edge profile folder `FLARE_BROWSER_PROFILE` (`..\woodmac_edge_profile`, channel `msedge`). Microsoft's "stay signed in" cookie is about 89 days; WoodMac page cookies about 24 h | Renewed on each sign-in |
| **Service account** (`WOODMAC_USERNAME` / `WOODMAC_PASSWORD`) | Browser mode, second choice | Env vars. Not usable for Equinor staff, because WoodMac redirects them to Equinor SSO | n/a |
| **Saved session** | Browser mode, last choice | `FLARE_CACHE_DIR/woodmac_session.json`, then secret `WOODMAC_STORAGE_STATE` (made by `save_session`) | Short (refresh tokens rotate) |
| **Databricks SQL** | Collector, backend API (the labelling tool and report use no Databricks) | Service principal when `DATABRICKS_USE_SERVICE_PRINCIPAL=true`: `DATABRICKS_SERVER_HOSTNAME`, `DATABRICKS_HTTP_PATH`, `DATABRICKS_TENANT_ID`, `DATABRICKS_CLIENT_ID`, `DATABRICKS_CLIENT_SECRET`, `DATABRICKS_WORKSPACE_RESOURCE_ID`. On Radix these are the six `secrets:` of the component; locally they are in `.env`. If the flag is off, `DATABRICKS_TOKEN` is used | Managed by the SDK |

Browser-mode sign-in order (`session.sign_in`): browser profile, then service account, then saved
session. The first that works wins.

The service principal must be allowed to create tables in `FLARE_MONITOR_SCHEMA`
(`ensure_tables()` runs `CREATE TABLE IF NOT EXISTS` for all four tables on startup).

---

## 6. Tables: who reads and writes what

Schema: `ms_vulcan_gplng_plab.trader_news_app` (`FLARE_MONITOR_SCHEMA`).

| Table | Columns | Written by | Read by |
|---|---|---|---|
| `flare_observations` | `camera_id, image_ts, image_name, image_sha256, label, usable, hot_pixels, peak_delta, score, classifier_version, ingested_at` | Any collector (Radix, or your local one), `MERGE` on `(camera_id, image_ts)` | Collector at startup (dedupe window), backend API (timelines) |
| `flare_camera_state` | `camera_id, plant, state, since, last_image_at, last_label, last_usable, last_score, updated_at` | Collector, `MERGE` on `camera_id` | Collector at startup (resume), backend API (cards) |
| `flare_events` | `camera_id, plant, event_ts, previous_state, state, alert, reason` | Collector, `MERGE` on the event | Backend API (recent changes, last 50) |
| `flare_api_token` | `id, access_token, expires_at, updated_at, updated_by` | `publish_token` (desktop task) | Radix collector (and your local API-mode collector) |

Component by component:

| Component | Reads | Writes | Notes |
|---|---|---|---|
| Radix `flare-collector` | `flare_api_token`, `flare_observations` (dedupe), `flare_camera_state` | `flare_observations`, `flare_camera_state`, `flare_events`, `/tmp/flare_images` (ephemeral) | Needs the six Databricks secrets only |
| Desktop `publish_token` | Edge profile | `flare_api_token` | |
| Local collector (optional) | same as Radix, plus the Edge profile in browser mode | same as Radix, plus `woodmac_images/` | **Writes to the same live tables**, so do not run it alongside the Radix collector |
| `fetch_images` | Edge profile | `woodmac_images/` only | No Databricks, nothing classified |
| Labelling tool `serve` | `woodmac_images/`, `flare_labels.json`, `.env` (`FLARE_CAMERAS`) | `flare_labels.json` | No Databricks, no login. Listens on `127.0.0.1:8765` only |
| Labelling `report` | same as `serve` | prints to the terminal | Does not write any file |
| Backend API `GET /api/v1/flare-monitor/overview?hours=6` | `flare_camera_state`, `flare_observations` (last 1 to 24 h), `flare_events` (last 50) | creates the tables if missing | A camera with no image for 30 min is shown as `unknown` even if the collector has crashed (`stale`) |
| Frontend `/flare_monitor` | the API above | none | Refreshes every minute |

There is no automatic cleanup of the Databricks tables. Rows stay until you delete them, which is
how the Berth and Plaquemines rows were removed (`DELETE ... WHERE camera_id IN (...)`).
`classifier_version` records which rule produced each row. Old rows keep their old label when the
rule changes; there is no re-scoring job.

---

## 7. Local versus deployed

| | Deployed (Radix) | Local (your desktop) |
|---|---|---|
| Collector | Pod `flare-collector`, API mode, runs 24/7 | Optional, started by hand; browser mode unless you set `FLARE_SOURCE=api` |
| Config source | `radixconfig.yaml` `variables:` (`FLARE_CAMERAS`, `FLARE_IMAGE_TIMEZONE`, `FLARE_CACHE_HOURS: "6"`, ...) | `../.env` (read relative to `backend/`). **Real environment variables override `.env`** |
| Image storage | `/tmp/flare_images`, ephemeral, purged after 6 h, lost on restart. **You cannot get these images** | `woodmac_images/` (`FLARE_CACHE_DIR`), kept `FLARE_CACHE_HOURS` (your `.env`: 720 = 30 days) by the collector's purge |
| Login to WoodMac | Token from `flare_api_token` | Edge profile (SSO) |
| Databricks auth | Radix secrets | `.env` |
| Labels | Not used by the pod | `flare_labels.json` (tracked in git) |
| How it gets tuned | `FLARE_CAMERAS` in `radixconfig.yaml`, then redeploy | Same JSON in `.env` (the report and labelling tool read it from there) |

Because the deployed images are not downloadable, **every image you label must be collected on
your desktop**.

Keep `.env` and `radixconfig.yaml` `FLARE_CAMERAS` identical. The report builds its suggestion on
top of the `.env` value, so a stale `.env` produces a stale suggestion.

---

## 8. Step-by-step: collect, label, check, deploy

### 8.0 One-time setup

1. Edge profile signed in to WoodMac: the folder `woodmac_edge_profile` already exists. If
   `publish_token` ever reports "profile is signed out", open WoodMac once by hand in that
   profile, then close Edge completely.
2. Register the token task (once): `.\scripts\register-flare-token-task.ps1`, then
   `Start-ScheduledTask -TaskName FlareMonitor-PublishToken`. Check that
   `flare_api_token.expires_at` is about 24 h ahead.
3. `.env` has `FLARE_CAMERAS`, the Databricks variables, `FLARE_BROWSER_PROFILE`,
   `FLARE_BROWSER_CHANNEL=msedge`, `FLARE_SSO_USERNAME`, `FLARE_CACHE_DIR=../woodmac_images`,
   `FLARE_CACHE_HOURS=720`.
4. Make sure no stale `FLARE_CAMERAS` environment variable is set in your terminal:
   `Get-ChildItem Env:FLARE*`. Clear it with `Remove-Item Env:FLARE_CAMERAS`.

### 8.1 Collect images for labelling

All commands run from `backend\`.

| Goal | Command | How long it collects | Writes to Databricks? |
|---|---|---|---|
| **A burst of history** (best for a first pass) | `uv run --group collector python -m app.features.flare_monitor.collector.fetch_images --hours 12` | One run loads the last `--hours` (default 12) of frames and waits until no new images arrive, at most `--max-seconds` (default 300). WoodMac returns at most 24 h per request, so treat 24 h as the safe maximum per run | No |
| **A specific day** (for example a day you know the flare was off) | `uv run --group collector python -m app.features.flare_monitor.collector.fetch_images --date 2026-10-07 --camera 1093` (add `--to <date>` for a range, repeat `--camera` for several; or `--since 2026-12-06T23:00-06:00` for everything from a time, with its time zone, up to now) | Every frame dated that day (about 284 per camera), straight from the camera API with the stored token: no browser, no dashboard change. WoodMac keeps months of history (tested back to 1 Aug 2026). The date is the one in the file names, from a fixed UTC-5 clock | No |
| **Continuous collection** | `uv run --group collector python -m app.features.flare_monitor.collector` | Runs until you stop it: one cycle every 5 min, images kept 720 h (30 days) | **Yes** (live tables) |

How much do you get? A camera publishes a frame about every 5 to 7 minutes, so about 140 frames
per 12 hours and 200 to 290 per day. Your saved set covers roughly 12 hours (23 to 24 Nov) per
camera.

**How long should you collect?**

- You need both states for every camera, with at least about 30 labelled images of each (the
  report warns below 20 labels per camera and says to aim for 30+).
- A flare that is always on gives you no "no flare" examples at all, however long you collect.
  Plan on at least 24 to 48 hours so night and day, weather and auto-gain changes are covered,
  and longer for plants that rarely turn off.
- To find the times a plant actually went off, look at the live data:
  `SELECT * FROM ...flare_events WHERE camera_id = '...' ORDER BY event_ts DESC`, or the
  recent-changes list on the page. Then make sure those hours are inside a `fetch_images` run.
  Because `fetch_images` only reaches back `--hours` from now, a short off period can be missed if
  you wait too long; run it daily or leave the local collector running.
- `fetch_images` skips files that already exist, so repeating it only adds new frames. It does not
  purge old ones; only the continuous collector purges (by file modification time).
- If you run the local collector for this, **stop the Radix collector first or accept that both
  write to the same tables** with different rules (they overwrite each other's states).

Older option: `collect_woodmac_images.py` in the repo root also saves images without Databricks.

### 8.2 Label

1. `uv run --group collector python -m app.features.flare_monitor.labelling serve`
2. Open http://127.0.0.1:8765. It shows only the cameras in `FLARE_CAMERAS`, from
   `..\woodmac_images` (override with `--images`). Labels save to `..\flare_labels.json` on every
   click.
3. For each camera:
   - Pick the camera and set **Show** to "All images" to see everything.
   - **Drag a region** around the flare (blob) or the glowing stack (glow). Keep always-hot
     stacks out of a blob region. The region is stored per camera in `flare_labels.json`.
   - Press **F** (flare), **N** (no flare), **U** (unsure, ignored), **X** (obstructed or
     unusable). Arrow keys move; Backspace clears a label. Leave "Show the rule's guess" off to
     stay unbiased.
4. Label both states. A camera with only flare labels shows a meaningless 100% and gets no
   suggestion.

The tool and the report assume file names are in `America/New_York` wall-clock time
(`--timezone` if that ever changes). That clock is UTC-5 as verified against WoodMac's headers.

### 8.3 Run the report

`uv run --group collector python -m app.features.flare_monitor.labelling report`
(or the "Check the rule against my labels" button). It takes a couple of minutes.

For each camera it prints how often the **current** `.env` rule agrees with your labels (missed
flares, false flares, uncertain), then, if you have both flare and no-flare labels, a "Best"
line: it sweeps blob settings (`hot_delta` 30 to 150, `min_pixels` 10 to 800) and glow levels, and
suggests glow only if it beats blob by a margin of `max(1, labelled/50)` images. At the end it
prints one **paste-ready `FLARE_CAMERAS` JSON** that keeps every camera's plant name, applies the
regions you drew, and swaps in the new thresholds (replacing old tuning keys).

How to read it: ignore 100% on cameras with no no-flare labels; distrust a suggestion built on
very few no-flare images (for example 7); a `glow_clear` and `glow_flare` only a few grey levels
apart will flip with brightness drift.

### 8.4 Apply the result

1. Compare the printed JSON with your current value. If nothing changed, you are done.
2. Paste it as `FLARE_CAMERAS=...` in `.env` and as `FLARE_CAMERAS: '...'` in `radixconfig.yaml`
   (single-quoted YAML string, so the JSON must not contain a single quote). Also update the
   README example if it changed.
3. Re-run the report once. Agreement should now match the "Best" percentage. Check
   `parse_cameras` accepts it (a bad value stops the collector at startup).

### 8.5 Push it live

1. `git add radixconfig.yaml README.md flare_labels.json` (images, `.env` and the Edge profile are
   git-ignored). Commit and push `flaring-scraper/cheyenne`.
2. Open a pull request and merge to `main`. The merge must include the glow-mode code
   (`CLASSIFIER_VERSION = "thermal-3"`): until it is merged and Radix rebuilds, the pod keeps
   running the old rule (`thermal-blob-1`).
3. Radix rebuilds the collector from `backend/Dockerfile.collector`. The image has not been
   built locally (Docker is not available on this machine), so watch the first build. Its
   Playwright base image tag must match the `playwright` version in `uv.lock`.
4. Stop any local collector before the pod starts (single writer).

### 8.6 Verify

| Check | How | Good looks like |
|---|---|---|
| Pod running | Radix console, `flare-collector` logs | `Flare collector started in API mode: N camera(s) configured` with the right N |
| Reading frames | Logs | `API read: X frame(s) downloaded, Y new` every cycle |
| Token fine | Logs, and `SELECT expires_at FROM ...flare_api_token` | No "expired" or "rejected" warnings |
| New rule live | `SELECT classifier_version, count(*) FROM ...flare_observations WHERE ingested_at > now() - interval 1 hour GROUP BY 1` | `thermal-3` |
| Cameras present | `SELECT camera_id, max(image_ts) FROM ...flare_observations GROUP BY 1` | Every tracked camera within about 10 minutes |
| Page | `/flare_monitor` | Cards with state, "Updated" timestamps, no stale badges |

### 8.7 Routine upkeep

- Daily: nothing, as long as the desktop is on and signed in (token task).
- After a weekend with the desktop off: the pod backfills up to 96 h once the token is refreshed.
- When you add a camera: add it to `FLARE_CAMERAS` in both places, redeploy, then collect, label
  and tune it like any other. Remember a new camera in API mode starts with only one hour of
  history.
- When a camera goes `unknown`: check the log for "not in WoodMac's camera list" (name or id
  mismatch), or whether WoodMac has stopped publishing for it.
- Re-run the calibration loop after a seasonal change, a camera move, or if a plant's state looks
  wrong against reality.

---

## 9. Settings reference

| Setting | Default | Used for |
|---|---|---|
| `FLARE_SOURCE` | `browser` (Radix: `api`) | Browser page or camera API |
| `FLARE_CAMERAS` | empty = all | JSON of cameras: file-name id, `plant` (exact WoodMac name), `roi`, tuning |
| `FLARE_POLL_SECONDS` | 300 | Cycle interval |
| `FLARE_HOURS_BACK` | 1 | History read for a camera with no stored state |
| `FLARE_BACKFILL_HOURS` | 96 | Longest gap the API collector backfills |
| `FLARE_SETTLE_SECONDS` | 30 | Browser mode wait after reload |
| `FLARE_MISSING_MINUTES` | 30 | No image this long means `unknown` (collector and API) |
| `FLARE_FLARE_REQUIRED` / `FLARE_CLEAR_REQUIRED` / `FLARE_UNUSABLE_REQUIRED` | 2 / 3 / 3 | Hysteresis |
| `FLARE_IMAGE_TIMEZONE` | `America/New_York` | Zone of the timestamps inside file names |
| `FLARE_CACHE_DIR` / `FLARE_CACHE_HOURS` | `/tmp/flare_images` / 6 (local `.env`: `../woodmac_images` / 720) | Image folder and retention |
| `FLARE_BROWSER_PROFILE` / `FLARE_BROWSER_CHANNEL` / `FLARE_SSO_USERNAME` | unset | Edge profile sign-in |
| `FLARE_HEADED` | false | Show the browser (debugging) |
| `FLARE_NO_SANDBOX` | false | Container without user namespaces |
| `WOODMAC_API_BASE` | `https://api.genscape.com/natgas/iot/v1` | Camera API |
| `WOODMAC_ACCESS_TOKEN` | unset | Use this token instead of the table (testing) |
| `FLARE_MONITOR_SCHEMA` | `ms_vulcan_gplng_plab.trader_news_app` | Where the four tables live |

---

## 10. Gotchas that have already bitten

1. **Environment variables beat `.env`.** A stale `FLARE_CAMERAS` in your terminal makes a local
   collector ignore your edits (it kept processing the removed Plaquemines cameras and never
   saw LNG Canada Train 2).
2. **Two collectors, one set of tables.** The Radix pod and a local run both write
   `flare_observations` and `flare_camera_state`. With different rules they flip states back and
   forth.
3. **Config is read at startup.** Restart after editing `FLARE_CAMERAS`.
4. **Removing a camera needs three clean-ups**: the config (both files), its Databricks rows, and
   its local image folder. Browser mode also leaves it on the WoodMac dashboard until the
   collector next signs in.
5. **Only-flare labels prove nothing.** Eight cameras read "flare" over 99% of the time with no
   no-flare labels, so their state cannot be trusted yet (a pilot flame or background heat may
   be detected as a flare).
6. **Glow levels depend on the region.** Redrawing a glow camera's region changes its brightness
   scale, so its old `glow_clear` and `glow_flare` no longer apply. Run the report again.
7. **Golden Pass (1597) is in glow mode with no levels**, so every image is `uncertain` until you
   label some cool images.
8. **The token needs your desktop.** No sign-in on the desktop for about a day means the
   deployed collector stops getting frames.
9. **`flare_api_token` contains a credential.** Restrict access to that table.

## 11. File map

| Path | What it is |
|---|---|
| `backend/app/features/flare_monitor/collector/` | Collector: `worker.py` (browser mode), `api_worker.py` (API mode), `api_source.py`, `processor.py`, `classifier.py`, `state.py`, `session.py`, `cameras.py`, `publish_token.py`, `fetch_images.py`, `settings.py`, `cache.py`, `filenames.py` |
| `backend/app/features/flare_monitor/labelling/` | Local labelling tool and report: `server.py`, `index.html`, `store.py`, `images.py`, `evaluate.py`, `__main__.py` |
| `backend/app/features/flare_monitor/{repository,service,router,schemas,dependencies}.py` | Tables and the web API |
| `frontend/src/features/flare_monitor/`, `frontend/src/routes/_layout/flare_monitor.tsx` | The page |
| `backend/Dockerfile.collector`, `radixconfig.yaml` (`flare-collector`) | Deployment |
| `scripts/register-flare-token-task.ps1` | Registers the token scheduled task |
| `flare_labels.json` | Your labels and drawn regions (tracked in git) |
| `woodmac_images/`, `woodmac_edge_profile/`, `.env` | Local only, git-ignored |
| `backend/tests/features/test_flare_monitor.py` | Tests for the collector, state, classifier, labelling and report |
