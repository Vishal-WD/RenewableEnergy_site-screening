import io
import json
import os
import urllib.error
import unittest
from unittest.mock import patch

from python.ai_service import (
    climate_quality,
    find_anomalies,
    find_date_gaps,
    gemini_text,
    run_task,
    summarize_dataset,
    terrain_analysis,
)


class AnalysisTests(unittest.TestCase):
    def setUp(self):
        self.dataset = {
            "source": "Test climate source",
            "records": [
                {
                    "date": f"2024-01-{day:02d}",
                    "solar": 5.0,
                    "wind10m": 4.0,
                    "temperature": 25.0,
                    "precipitation": 1.0,
                }
                for day in range(1, 11)
            ],
        }

    def test_summary_is_calculated_from_daily_records(self):
        self.dataset["records"][1]["solar"] = None
        summary = summarize_dataset(self.dataset)
        self.assertEqual(summary["recordCount"], 10)
        self.assertEqual(summary["variables"]["solar"]["validDays"], 9)
        self.assertEqual(summary["variables"]["solar"]["missingDays"], 1)
        self.assertEqual(summary["variables"]["solar"]["coveragePct"], 90.0)
        self.assertEqual(summary["variables"]["wind10m"]["mean"], 4.0)

    def test_gap_detection_reports_missing_calendar_days(self):
        records = [
            {"date": "2024-01-01"},
            {"date": "2024-01-04"},
            {"date": "invalid"},
        ]
        self.assertEqual(find_date_gaps(records), [{
            "after": "2024-01-01",
            "before": "2024-01-04",
            "missingDays": 2,
        }])

    def test_anomaly_detection_flags_a_robust_outlier(self):
        records = list(self.dataset["records"])
        records[5]["solar"] = 100
        anomalies = find_anomalies(records)
        self.assertTrue(any(item["date"] == "2024-01-06" and item["variable"] == "solar" for item in anomalies))

    def test_quality_report_does_not_claim_flags_are_errors(self):
        results = climate_quality([self.dataset])
        report = run_task({"task": "quality", "datasets": [self.dataset]})
        self.assertEqual(results[0]["summary"]["recordCount"], 10)
        self.assertIn("do not prove a source-data error", report["report"])

    def test_site_analysis_orchestrates_distinct_python_agents(self):
        terrain = {
            "rows": 3,
            "columns": 3,
            "elevations": [100 + row * 2 + column for row in range(3) for column in range(3)],
            "source": "Test DEM",
        }
        result = run_task({
            "task": "site_analysis",
            "datasets": [self.dataset],
            "terrain": terrain,
            "site": {"radiusKm": 1},
        })
        self.assertEqual(result["provider"], "Python agent workflow")
        self.assertEqual(
            [agent["id"] for agent in result["agents"]],
            ["climate-summary-agent", "data-quality-agent", "terrain-analysis-agent"],
        )
        self.assertTrue(all(agent["status"] == "completed" for agent in result["agents"]))
        self.assertEqual(result["agents"][0]["output"][0]["recordCount"], 10)
        self.assertEqual(result["agents"][2]["output"]["validPoints"], 9)

    def test_site_analysis_marks_missing_inputs_as_skipped(self):
        result = run_task({
            "task": "site_analysis",
            "datasets": [self.dataset],
            "terrain": None,
        })
        self.assertEqual(result["agents"][2]["status"], "skipped")
        self.assertEqual(result["agents"][0]["status"], "completed")

    def test_site_analysis_surfaces_an_agent_error_without_stopping_others(self):
        result = run_task({
            "task": "site_analysis",
            "datasets": [self.dataset],
            "terrain": {"rows": 2, "columns": 2, "elevations": [1, 2, 3, 4]},
            "site": {"radiusKm": 1},
        })
        self.assertEqual(result["agents"][0]["status"], "completed")
        self.assertEqual(result["agents"][1]["status"], "completed")
        self.assertEqual(result["agents"][2]["status"], "failed")
        self.assertIn("valid elevation grid", result["agents"][2]["summary"])

    def test_terrain_summary_uses_sampled_elevations(self):
        elevations = [100 + row * 2 + column for row in range(3) for column in range(3)]
        result = terrain_analysis({"rows": 3, "columns": 3, "elevations": elevations}, 1)
        self.assertEqual(result["validPoints"], 9)
        self.assertEqual(result["minimumElevationM"], 100)
        self.assertEqual(result["maximumElevationM"], 106)
        self.assertGreater(result["meanEstimatedSlopeDeg"], 0)

    def test_ai_answer_does_not_call_model_without_required_readings(self):
        with self.assertRaisesRegex(ValueError, "Fetch climate readings"):
            run_task({"task": "ai_summarize", "datasets": []})

    def test_gemini_key_is_sent_in_header_not_url(self):
        response = io.BytesIO(json.dumps({
            "status": "completed",
            "steps": [{
                "type": "model_output",
                "content": [{"type": "text", "text": "Test response"}],
            }],
        }).encode("utf-8"))
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-secret", "GEMINI_MODEL": "gemini-3.8-flash"}):
            with patch("python.site_intelligence.providers.gemini.urllib.request.urlopen", return_value=response) as urlopen:
                self.assertEqual(gemini_text("Test prompt"), "Test response")

        request = urlopen.call_args.args[0]
        self.assertNotIn("test-secret", request.full_url)
        self.assertEqual(request.get_header("X-goog-api-key"), "test-secret")
        self.assertEqual(request.full_url, "https://generativelanguage.googleapis.com/v1beta/interactions")
        self.assertEqual(request.get_header("Api-revision"), "2026-05-20")
        self.assertEqual(json.loads(request.data)["model"], "gemini-3.8-flash")
        self.assertFalse(json.loads(request.data)["store"])

    def test_gemini_404_suggests_checking_configured_model(self):
        error_body = io.BytesIO(json.dumps({
            "error": {"message": "Model is unavailable"}
        }).encode("utf-8"))
        http_error = urllib.error.HTTPError(
            "https://generativelanguage.googleapis.com/v1beta/interactions",
            404,
            "Not Found",
            {},
            error_body,
        )
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-secret", "GEMINI_MODEL": "disabled-model"}):
            with patch("python.site_intelligence.providers.gemini.urllib.request.urlopen", side_effect=http_error):
                with self.assertRaisesRegex(RuntimeError, "Check GEMINI_MODEL in .env"):
                    gemini_text("Test prompt")

    def test_gemini_reads_documented_output_text_response(self):
        response = io.BytesIO(json.dumps({
            "status": "completed",
            "output_text": "Documented response",
        }).encode("utf-8"))
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-secret", "GEMINI_MODEL": "gemini-3.8-flash"}):
            with patch("python.site_intelligence.providers.gemini.urllib.request.urlopen", return_value=response):
                self.assertEqual(gemini_text("Test prompt"), "Documented response")

    def test_gemini_requires_an_api_key(self):
        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            with self.assertRaisesRegex(ValueError, "Add GEMINI_API_KEY"):
                gemini_text("Test prompt")


if __name__ == "__main__":
    unittest.main()
