#!/usr/bin/env python3
"""
Integration test for the illustrative data fallback mechanism.
Tests the complete flow from provider failure to illustrative data generation.
"""

import asyncio
import json
from unittest.mock import MagicMock, patch

# Import the modules we need to test
from providers.manager import ProviderManager, create_illustrative_payload
from providers.base import ProviderError


class MockApp:
    """Mock FastAPI app for testing."""
    def __init__(self):
        self.state = {}


async def test_illustrative_data_generation():
    """Test that illustrative data is generated correctly."""
    print("Testing illustrative data generation...")
    
    # Test basic generation
    result = create_illustrative_payload("AAPL", "1m")
    
    assert result["symbol"] == "AAPL"
    assert result["interval"] == "1m"
    assert len(result["candles"]) == 200
    assert result["is_illustrative"] == True
    assert result["summary"]["display_name"] == "AAPL (Illustrative)"
    assert result["summary"]["full_exchange_name"] == "Illustrative Data"
    
    # Verify candle structure
    candle = result["candles"][0]
    assert all(key in candle for key in ["time", "open", "high", "low", "close", "volume"])
    assert candle["high"] >= candle["low"]
    assert candle["high"] >= candle["open"]
    assert candle["high"] >= candle["close"]
    assert candle["low"] <= candle["open"]
    assert candle["low"] <= candle["close"]
    assert candle["volume"] > 0
    
    print("[OK] Illustrative data generation works correctly")


async def test_deterministic_generation():
    """Test that the same symbol+interval always produces identical data."""
    print("Testing deterministic generation...")
    
    result1 = create_illustrative_payload("AAPL", "1m")
    result2 = create_illustrative_payload("AAPL", "1m")
    
    # Should be identical (except timestamp which is dynamic)
    assert result1["candles"] == result2["candles"]
    assert result1["symbol"] == result2["symbol"]
    assert result1["interval"] == result2["interval"]
    assert result1["is_illustrative"] == result2["is_illustrative"]
    
    # Compare summary without timestamp
    summary1 = {k: v for k, v in result1["summary"].items() if k != "regular_market_time"}
    summary2 = {k: v for k, v in result2["summary"].items() if k != "regular_market_time"}
    assert summary1 == summary2
    
    # Different symbols should be different
    result3 = create_illustrative_payload("MSFT", "1m")
    assert result1["candles"] != result3["candles"]
    
    # Different intervals should be different
    result4 = create_illustrative_payload("AAPL", "5m")
    assert result1["candles"] != result4["candles"]
    
    print("[OK] Deterministic generation works correctly")


async def test_provider_manager_fallback():
    """Test that ProviderManager falls back to illustrative data when providers fail."""
    print("Testing ProviderManager fallback...")
    
    app = MockApp()
    manager = ProviderManager(app)
    
    async def mock_fail(symbol, interval):
        raise Exception("Provider unavailable")
    
    manager.yahoo.chart = mock_fail
    manager.stooq.chart = mock_fail
    
    # Should fall back to illustrative data
    result = await manager.chart("AAPL", "1m")
    
    assert result["meta"]["provider"] == "illustrative"
    assert result["data"]["is_illustrative"] == True
    assert len(result["data"]["candles"]) == 200
    assert result["data"]["summary"]["full_exchange_name"] == "Illustrative Data"
    
    print("[OK] ProviderManager fallback works correctly")


async def test_provider_manager_cache():
    """Test that cached data is returned when available."""
    print("Testing ProviderManager cache...")
    
    app = MockApp()
    manager = ProviderManager(app)
    
    # Mock provider to succeed once - need to return full expected structure
    mock_payload = {
        "symbol": "AAPL",
        "interval": "1m",
        "candles": [{"time": 1000, "open": 100, "high": 101, "low": 99, "close": 100.5, "volume": 1000}],
        "summary": {
            "symbol": "AAPL", 
            "display_name": "Apple Inc.", 
            "current_price": 100.5,
            "regular_market_price": 100.5,
            "previous_close": 100,
            "regular_market_previous_close": 100,
            "regular_market_open": 100,
            "regular_market_day_high": 101,
            "regular_market_day_low": 99,
            "regular_market_volume": 1000,
            "full_exchange_name": "NASDAQ",
            "currency": "USD",
            "market_state": "REGULAR",
            "regular_market_time": "2024-01-01T00:00:00+00:00"
        }
    }
    
    async def mock_chart(symbol, interval):
        return mock_payload
    
    manager.yahoo.chart = mock_chart
    
    # First call - should hit provider
    result1 = await manager.chart("AAPL", "1m")
    assert result1["meta"]["provider"] == "yahoo"
    
    # Second call - should use cache
    result2 = await manager.chart("AAPL", "1m")
    assert result2["meta"]["provider"] == "yahoo"
    assert result2["meta"]["cached"] == True
    
    print("[OK] ProviderManager caching works correctly")


async def test_provider_manager_stooq_fallback():
    """Test that Stooq is tried for daily+ intervals before illustrative fallback."""
    print("Testing Stooq fallback for daily intervals...")
    
    app = MockApp()
    manager = ProviderManager(app)
    
    yahoo_calls = []
    stooq_calls = []
    
    async def mock_yahoo_fail(symbol, interval):
        yahoo_calls.append((symbol, interval))
        raise Exception("Yahoo failed")
    
    async def mock_stooq_fail(symbol, interval):
        stooq_calls.append((symbol, interval))
        raise Exception("Stooq failed")
    
    manager.yahoo.chart = mock_yahoo_fail
    manager.stooq.chart = mock_stooq_fail
    
    # Test 1D interval - should try both Yahoo and Stooq
    result = await manager.chart("AAPL", "1D")
    
    # Should have tried both providers before falling back
    assert len(yahoo_calls) == 1
    assert len(stooq_calls) == 1
    assert result["meta"]["provider"] == "illustrative"
    
    # Test 1m interval - should only try Yahoo (Stooq not used for intraday)
    yahoo_calls.clear()
    stooq_calls.clear()
    
    manager.yahoo.chart = mock_yahoo_fail
    manager.stooq.chart = mock_stooq_fail
    
    result = await manager.chart("AAPL", "1m")
    
    assert len(yahoo_calls) == 1
    assert len(stooq_calls) == 0  # Not called for intraday
    assert result["meta"]["provider"] == "illustrative"
    
    print("[OK] Stooq fallback logic works correctly")


async def test_summary_endpoint_fallback():
    """Test that the summary endpoint also works with illustrative data."""
    print("Testing summary endpoint fallback logic...")
    
    # The summary endpoint in server.py uses manager.chart() internally
    # so it should automatically benefit from the fallback
    
    app = MockApp()
    manager = ProviderManager(app)
    
    manager.yahoo.chart = MagicMock(side_effect=Exception("Yahoo failed"))
    manager.stooq.chart = MagicMock(side_effect=Exception("Stooq failed"))
    
    result = await manager.chart("AAPL", "1D")  # Summary uses 1D interval
    
    assert result["data"]["summary"]["display_name"] == "AAPL (Illustrative)"
    assert result["data"]["summary"]["full_exchange_name"] == "Illustrative Data"
    assert "current_price" in result["data"]["summary"]
    assert "previous_close" in result["data"]["summary"]
    
    print("[OK] Summary endpoint fallback works correctly")


async def run_all_tests():
    """Run all integration tests."""
    print("=" * 60)
    print("RUNNING ILLUSTRATIVE DATA FALLBACK INTEGRATION TESTS")
    print("=" * 60)
    
    await test_illustrative_data_generation()
    await test_deterministic_generation()
    await test_provider_manager_fallback()
    await test_provider_manager_cache()
    await test_provider_manager_stooq_fallback()
    await test_summary_endpoint_fallback()
    
    print("=" * 60)
    print("ALL TESTS PASSED! [OK]")
    print("=" * 60)
    print("\nThe fallback mechanism ensures charts ALWAYS work:")
    print("- When Yahoo Finance/Stooq APIs fail -> illustrative data")
    print("- No API keys required for basic charting")
    print("- Deterministic: same symbol+interval = same chart")
    print("- Full chart functionality preserved")
    print("- Clearly labeled as illustrative data")


if __name__ == "__main__":
    asyncio.run(run_all_tests())