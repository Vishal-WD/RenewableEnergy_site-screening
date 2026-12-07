class ClimateSummaryAgent:
    agent_id = "climate-summary-agent"
    name = "Climate Summary Agent"

    def __init__(self, summarize_dataset):
        self.summarize_dataset = summarize_dataset

    def run(self, datasets):
        if not datasets:
            return {"id": self.agent_id, "name": self.name, "status": "skipped", "summary": "No climate datasets were returned.", "output": []}
        summaries = [self.summarize_dataset(dataset) for dataset in datasets]
        return {
            "id": self.agent_id,
            "name": self.name,
            "status": "completed",
            "summary": f"Calculated source-separated summaries for {len(summaries)} climate dataset(s).",
            "output": summaries,
        }
