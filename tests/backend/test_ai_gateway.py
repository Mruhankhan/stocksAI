import json
import os
import unittest
from unittest import mock

from fastapi import HTTPException

from backend.ai_gateway import (
    configured_models,
    gateway_status,
    parse_analysis,
    validate_analysis_input,
)


class GatewayTests(unittest.TestCase):
    def test_status_does_not_expose_credential(self):
        status = gateway_status()
        self.assertNotIn("apiKey", status)
        self.assertNotIn("key", {key.lower() for key in status})
        self.assertTrue(status["localOnly"])

    def test_configured_default_model_is_reported(self):
        with mock.patch.dict(os.environ, {"FREELLMAPI_DEFAULT_MODEL": "nemotron-3-ultra-550b", "FREELLMAPI_FAST_MODEL": "gpt-oss-20b"}):
            self.assertEqual(gateway_status()["defaultModel"], "nemotron-3-ultra-550b")
            self.assertIn("gpt-oss-20b", configured_models())
            self.assertIn("nemotron-3-ultra-550b", configured_models())

    def test_invalid_default_model_falls_back_to_auto(self):
        with mock.patch.dict(os.environ, {"FREELLMAPI_DEFAULT_MODEL": "bad model!!"}, clear=False):
            self.assertEqual(gateway_status()["defaultModel"], "auto")
            self.assertNotIn("bad model!!", configured_models())

    def test_structured_analysis(self):
        sections = ("trend", "structure", "momentum", "volume", "levels", "scenarios", "risk")
        result = parse_analysis(json.dumps({key: f"Observation for {key}" for key in sections}))
        self.assertEqual(result["trend"], "Observation for trend")

    def test_markdown_fence_is_accepted(self):
        sections = ("trend", "structure", "momentum", "volume", "levels", "scenarios", "risk")
        result = parse_analysis("```json\n" + json.dumps({key: key for key in sections}) + "\n```")
        self.assertEqual(result["risk"], "risk")

    def test_missing_sections_are_rejected(self):
        with self.assertRaises(ValueError):
            parse_analysis('{"trend":"Rising"}')

    def test_invalid_candles_are_rejected(self):
        with self.assertRaises(HTTPException):
            validate_analysis_input({"symbol": "AAPL", "interval": "1m", "candles": []})

    def test_valid_candles_are_bounded(self):
        candles = [{"time": index * 60, "open": 1, "high": 2, "low": 0.5, "close": 1.5, "volume": 100} for index in range(5)]
        symbol, interval, model, clean, fallback = validate_analysis_input({"symbol": "AAPL", "interval": "1m", "model": "auto", "candles": candles})
        self.assertEqual((symbol, interval, model, len(clean), fallback), ("AAPL", "1m", "auto", 5, True))

    def test_pinned_env_model_is_accepted_without_catalog_refresh(self):
        candles = [{"time": index * 60, "open": 1, "high": 2, "low": 0.5, "close": 1.5, "volume": 100} for index in range(5)]
        with mock.patch.dict(os.environ, {"FREELLMAPI_DEFAULT_MODEL": "gpt-oss-20b"}):
            from backend.ai_gateway import DISCOVERED_MODELS

            # Mirror the refresh gateway_models performs after a catalog load.
            DISCOVERED_MODELS.clear()
            DISCOVERED_MODELS.update(configured_models())
            self.assertIn("gpt-oss-20b", DISCOVERED_MODELS)
            symbol, interval, model, clean, fallback = validate_analysis_input({"symbol": "AAPL", "interval": "1m", "model": "gpt-oss-20b", "candles": candles})
            self.assertEqual(model, "gpt-oss-20b")

    def test_analysis_json_inside_leading_fence_parses(self):
        sections = ("trend", "structure", "momentum", "volume", "levels", "scenarios", "risk")
        payload = json.dumps({key: f"{key} paragraph" for key in sections})
        result = parse_analysis(f"```json\n{payload}\n```")
        self.assertEqual(set(result), set(sections))

    def test_reasoning_trace_around_json_is_extracted(self):
        sections = ("trend", "structure", "momentum", "volume", "levels", "scenarios", "risk")
        payload = json.dumps({key: f"{key} paragraph" for key in sections})
        result = parse_analysis(f"Here is the analysis:\n```json\n{payload}\n```\nHope it helps!")
        self.assertEqual(result["trend"], "trend paragraph")

    def test_prose_without_any_json_is_rejected(self):
        with self.assertRaises(ValueError):
            parse_analysis("We need to analyze the supplied candles. The trend appears up; momentum is mixed.")

    def test_truncated_json_is_rejected(self):
        with self.assertRaises(ValueError):
            parse_analysis('{"trend": "Rising", "structure": "')


if __name__ == "__main__":
    unittest.main()
