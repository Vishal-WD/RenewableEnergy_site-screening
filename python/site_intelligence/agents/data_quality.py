class DataQualityAgent:
    agent_id = "data-quality-agent"
    name = "Data Quality Agent"

    def __init__(self, climate_quality):
        self.climate_quality = climate_quality

    def run(self, datasets):
        if not datasets:
            return {"id": self.agent_id, "name": self.name, "status": "skipped", "summary": "No climate datasets were returned.", "output": []}
        reports = self.climate_quality(datasets)
        output = []
        for report in reports:
            summary = report["summary"]
            missing_values = sum(
                item["missingDays"]
                for item in summary["variables"].values()
            )
            output.append({
                "source": summary["source"],
                "recordCount": summary["recordCount"],
                "missingValueCount": missing_values,
                "dateGapCount": len(report["dateGaps"]),
                "anomalyFlagCount": len(report["anomalies"]),
                "dateGaps": report["dateGaps"][:20],
                "anomalyFlags": report["anomalies"][:20],
            })
        return {
            "id": self.agent_id,
            "name": self.name,
            "status": "completed",
            "summary": f"Checked {len(output)} climate dataset(s) for date gaps, missing values, and statistical flags.",
            "output": output,
        }
