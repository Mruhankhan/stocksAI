import { technicalSnapshot } from '#lib/chart-math.js';

const labels = { trend: 'Market trend', structure: 'Market structure', momentum: 'Momentum', volume: 'Volume', levels: 'Support and resistance', scenarios: 'Potential scenarios', risk: 'Risk observations' };

export class AIAnalysis {
  constructor(root, getContext) {
    this.root = root;
    this.getContext = getContext;
    this.model = 'auto';
    this.models = [];
    this.providerReady = false;
    this.request = null;
    this.result = null;
    this.root.querySelector('#ai-form').addEventListener('submit', event => {
      event.preventDefault();
      this.analyze();
    });
    this.root.querySelector('#ai-model').addEventListener('change', event => { this.model = event.target.value; });
    this.root.querySelector('#ai-refresh-models').addEventListener('click', () => this.loadModels());
    this.loadModels();
  }

  async loadModels() {
    const select = this.root.querySelector('#ai-model');
    const refresh = this.root.querySelector('#ai-refresh-models');
    refresh.disabled = true;
    this.setStatus('Discovering available models…');
    try {
      const response = await fetch('/api/ai/models', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Gateway unavailable');
      this.models = data.models || [];
      this.providerReady = data.configured;
      select.replaceChildren();
      const modes = [
        { id: 'auto', name: 'Best available (auto)', detail: 'Configured fallback chain' },
        { id: 'auto:fast', name: 'Fast (auto:fast)', detail: 'Speed-weighted gateway routing' },
      ];
      for (const model of [...modes, ...this.models]) {
        const option = document.createElement('option');
        option.value = model.id;
        option.textContent = model.name;
        option.title = model.detail || `${model.provider || ''}${model.contextWindow ? ` · ${model.contextWindow.toLocaleString()} tokens` : ''}`;
        select.append(option);
      }
      select.value = this.model;
      this.setStatus(this.providerReady ? `FreeLLMAPI · ${this.models.length} ready models` : 'FreeLLMAPI needs configuration');
    } catch (error) {
      this.providerReady = false;
      this.setStatus(`${error.message}. Local analysis is available.`);
    } finally {
      refresh.disabled = false;
    }
  }

  setStatus(text) {
    this.root.querySelector('#ai-provider-status').textContent = text;
  }

  renderLocal() {
    const { symbol, interval, candles } = this.getContext();
    const snapshot = technicalSnapshot(candles);
    if (!snapshot) return null;
    const last = candles.at(-1);
    const previous = candles.at(-2);
    return {
      trend: snapshot.trend,
      structure: snapshot.structure,
      momentum: `EMA 9 is ${snapshot.ema9 > snapshot.ema21 ? 'above' : 'below'} EMA 21. ${snapshot.vwapPosition}.`,
      volume: snapshot.volumeRatio === null ? 'Volume comparison is unavailable for this candle window.' : `Latest candle volume is ${snapshot.volumeRatio.toFixed(2)}× the recent average.`,
      levels: `Recent visible range: ${snapshot.low.toFixed(2)} to ${snapshot.high.toFixed(2)}.`,
      scenarios: `A move above ${snapshot.high.toFixed(2)} would extend the recent high; below ${snapshot.low.toFixed(2)} would break the recent low.`,
      risk: `${symbol} ${interval}: latest candle moved ${(last.close - previous.close).toFixed(2)}. Analysis covers only ${candles.length} displayed candles and does not predict future prices.`,
    };
  }

  renderResult(data, local = false) {
    const analysis = local ? data : data.analysis;
    const container = this.root.querySelector('#ai-results');
    container.replaceChildren();
    for (const [key, label] of Object.entries(labels)) {
      const section = document.createElement('section');
      const heading = document.createElement('h3');
      const body = document.createElement('p');
      heading.textContent = label;
      body.textContent = analysis[key];
      section.append(heading, body);
      container.append(section);
    }
    this.root.querySelector('#ai-disclaimer').textContent = local ? 'Deterministic analysis of the actual displayed candles. Not financial advice.' : data.disclaimer;
    this.root.querySelector('#ai-response-meta').textContent = local ? `${this.getContext().symbol} · ${this.getContext().interval} · Local technical engine` : `${data.requestedModel} → ${data.model}${data.fallbackAttempts ? ` · ${data.fallbackAttempts} fallback attempt${data.fallbackAttempts === 1 ? '' : 's'}` : ''}`;
    this.result = { data, local };
  }

  async analyze() {
    const button = this.root.querySelector('#ai-analyze');
    const mode = this.root.querySelector('#ai-mode').value;
    const { symbol, interval, candles } = this.getContext();
    if (candles.length < 5) {
      this.setStatus('Load at least five chart candles before analysis.');
      return;
    }
    this.request?.abort();
    this.request = new AbortController();
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = 'Analyzing…';
    this.root.querySelector('#ai-results').setAttribute('aria-busy', 'true');
    try {
      if (mode === 'local') {
        this.renderResult(this.renderLocal(), true);
        this.setStatus('Local technical engine');
        return;
      }
      this.setStatus(`Requesting ${this.model} through FreeLLMAPI…`);
      const response = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          interval,
          model: this.model,
          fallback: this.root.querySelector('#ai-fallback').checked,
          candles: candles.slice(-100),
        }),
        signal: this.request.signal,
      });
      const data = await response.json();
      if (!response.ok) {
        const error = new Error(data.error?.message || data.detail || `Analysis failed (${response.status})`);
        error.response = data.error;
        throw error;
      }
      this.renderResult(data);
      this.setStatus(`FreeLLMAPI · served by ${data.model}`);
    } catch (error) {
      if (error.name === 'AbortError') return;
      this.setStatus(error.message);
      this.root.querySelector('#ai-response-meta').textContent = error.response?.routedModel ? `Requested ${error.response.requestedModel} · served by ${error.response.routedModel} · response validation failed` : '';
      const local = this.renderLocal();
      if (local) {
        this.renderResult(local, true);
        this.root.querySelector('#ai-response-meta').textContent += `${error.response?.routedModel ? ' · ' : ''}provider request failed; local observations shown separately`;
      }
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.textContent = 'Analyze chart';
      this.root.querySelector('#ai-results').removeAttribute('aria-busy');
    }
  }

  reset() {
    this.request?.abort();
    this.root.querySelector('#ai-results').replaceChildren();
    this.root.querySelector('#ai-response-meta').textContent = '';
    this.root.querySelector('#ai-disclaimer').textContent = 'Choose local analysis or a discovered FreeLLMAPI model. AI responses are not financial advice.';
  }
}
