from .climate_summary import ClimateSummaryAgent
from .data_quality import DataQualityAgent
from .terrain_analysis import TerrainAnalysisAgent


class SiteAnalysisOrchestrator:
    def __init__(self, summarize_dataset, climate_quality, terrain_analysis):
        self.climate_summary_agent = ClimateSummaryAgent(summarize_dataset)
        self.data_quality_agent = DataQualityAgent(climate_quality)
        self.terrain_analysis_agent = TerrainAnalysisAgent(terrain_analysis)

    def run(self, datasets, terrain, radius_km):
        results = []
        steps = (
            (self.climate_summary_agent, lambda: self.climate_summary_agent.run(datasets)),
            (self.data_quality_agent, lambda: self.data_quality_agent.run(datasets)),
            (self.terrain_analysis_agent, lambda: self.terrain_analysis_agent.run(terrain, radius_km)),
        )
        for agent, execute in steps:
            try:
                results.append(execute())
            except (TypeError, ValueError) as error:
                results.append({
                    "id": agent.agent_id,
                    "name": agent.name,
                    "status": "failed",
                    "summary": str(error),
                    "output": None,
                })
        return results
