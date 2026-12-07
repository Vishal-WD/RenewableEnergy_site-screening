class TerrainAnalysisAgent:
    agent_id = "terrain-analysis-agent"
    name = "Terrain Analysis Agent"

    def __init__(self, terrain_analysis):
        self.terrain_analysis = terrain_analysis

    def run(self, terrain, radius_km):
        if terrain is None:
            return {"id": self.agent_id, "name": self.name, "status": "skipped", "summary": "No terrain grid was returned.", "output": None}
        output = self.terrain_analysis(terrain, radius_km)
        return {
            "id": self.agent_id,
            "name": self.name,
            "status": "completed",
            "summary": f"Summarized {output['validPoints']} of {output['totalPoints']} elevation points.",
            "output": output,
        }
