from fastapi import APIRouter

from app.api.routes import utils
from app.core.config import settings
from app.features.news.router import router as news_router
from app.features.pipeline.router import router as pipeline_router
from app.features.pipeline_nominations.router import router as pipeline_nominations_router
from app.features.lng_balance.router import router as lng_balance_router
from app.features.flare_monitor.router import router as flare_monitor_router
from app.features.mid_term_curves.router import router as mid_term_curves_router
from app.features.pipeline_notices.router import router as pipeline_notices_router
from app.features.plant_outages.router import router as plant_outages_router
from app.features.plants.router import router as plants_router
from app.features.powerline_monitoring.router import router as powerline_monitoring_router

api_router = APIRouter()
# api_router.include_router(login.router)
# api_router.include_router(users.router)
api_router.include_router(news_router, prefix="/news", tags=["news"])
api_router.include_router(pipeline_router, prefix="/news/pipeline", tags=["pipeline"])
api_router.include_router(
    pipeline_nominations_router,
    prefix="/pipeline-nominations",
    tags=["pipeline-nominations"],
)
api_router.include_router(lng_balance_router, prefix="/lng-balance", tags=["lng-balance"])
api_router.include_router(flare_monitor_router, prefix="/flare-monitor", tags=["flare-monitor"])
api_router.include_router(
    mid_term_curves_router,
    prefix="/mid-term-curves",
    tags=["mid-term-curves"],
)
api_router.include_router(
    powerline_monitoring_router,
    prefix="/powerline-monitoring",
    tags=["powerline-monitoring"],
)
api_router.include_router(
    plant_outages_router,
    prefix="/plant-outages",
    tags=["plant-outages"],
)
api_router.include_router(
    pipeline_notices_router,
    prefix="/pipeline-notices",
    tags=["pipeline-notices"],
)
api_router.include_router(plants_router, prefix="/plants", tags=["plants"])
api_router.include_router(utils.router, prefix="/utils", tags=["utils"])
# api_router.include_router(items.router)


# if settings.ENVIRONMENT == "local":
#     api_router.include_router(private.router)
