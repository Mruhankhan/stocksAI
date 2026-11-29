import json
import unittest

from fastapi import HTTPException

from ai_gateway import gateway_status, parse_analysis, validate_analysis_input


class GatewayTests(unittest.TestCase):
    def test_status_does_not_expose_credential(self):
        status = gateway_status()
        self.assertNotIn("apiKey", status)
        self.assertNotIn("key", {key.lower() for key in status})
        self.assertTrue(status["localOnly"])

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


if __name__ == "__main__":
    unittest.main()
