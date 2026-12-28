const L = (target, title, what, why, how, look) => ({ target, title, what, why, how, look });
export function expandWorkspaces(tours) {
  return tours.map(tour => {
    if (tour.id === 'maritime-basics') {
      const steps = tour.steps.map(s => s.title === 'Inspect a vessel' ? {
        ...s, how: 'With live AIS positions available and Demo fleet off, click near a vessel marker. Demo markers cannot be selected.',
        look: 'A detail card opens for a live vessel. The map is a reference view and is not for navigation.'
      } : s);
      steps.splice(1, 0, L('#ais-capabilities', 'Read AIS capabilities',
        'AIS is the Automatic Identification System. This panel reports live positions, static identity and session history availability.',
        'A missing capability explains why a marker or detail is absent.',
        'Read each status and the setup note. Open Waters follows the map center. Fintraffic provides regional snapshots.',
        'Historical tracks require an archive that is currently unavailable. Session history resets when the backend restarts.'));
      steps.splice(4, 0, L('#map-note', 'Read the reference map',
        'The map uses an equirectangular projection. Port marks and chokepoints provide geographic reference.',
        'A line between fixes shows the observed track, not a guaranteed route.',
        'Use the map note and status below the map to check whether you are viewing live or simulated data.',
        'The footer reports the number of vessels and freshness of the newest fix.'));
      steps.splice(5, 0, L('#vessel-card', 'Read a live vessel card',
        'The card shows MMSI, category, speed, course, last fix, track distance and destination when supplied.',
        'MMSI identifies the vessel; the timestamp helps you judge the age of its position.',
        'With Demo fleet off, select a live marker. Read its speed in knots and course in degrees. Use × to close the card.',
        'Missing destination or speed appears as a dash. Track distance is calculated from cached fixes.'));
      return { ...tour, steps };
    }
    if (tour.id === 'portfolio-basics') {
      const steps = [...tour.steps];
      const at = steps.findIndex(s => s.title === 'Read volatility and Sharpe');
      if (at >= 0) steps.splice(at + 1, 0,
        L('#risk-metrics > div:nth-child(1)', 'Total return and CAGR',
          'Total return measures the change over the whole window. CAGR expresses compounded growth as an annual rate.',
          'Annualizing helps compare different windows when there is enough history.',
          'Compare Total return with CAGR after building the report. Read the observation count and caveats.',
          'A rise from $10,000 to $11,000 is a 10% total return. CAGR depends on how many years elapsed.'),
        L('#risk-metrics > div:nth-child(3)', 'Annualized volatility',
          'Volatility measures how widely daily returns vary, scaled to an annual figure.',
          'A volatile portfolio can experience large swings in either direction.',
          'Read Volatility after building the report. Compare it across allocations using the same history range.',
          'A higher value indicates wider historical fluctuations. It does not predict the next day’s loss.'),
        L('#risk-metrics > div:nth-child(4)', 'Sharpe ratio',
          'Sharpe relates excess return to total return variability.',
          'It helps compare the return earned per unit of historical volatility.',
          'Read Sharpe alongside volatility and the number of daily closes. Compare reports over the same period.',
          'A higher ratio can indicate more return per unit of variability. Small samples make it unstable.'),
        L('#risk-metrics > div:nth-child(6)', 'Maximum drawdown',
          'Maximum drawdown is the deepest fall from a prior equity peak.',
          'It describes a historical setback that total return can hide.',
          'Read Max drawdown and locate the deepest dip on the drawdown chart.',
          'A decline from $12,000 to $9,000 is a 25% drawdown. Future losses can be larger.'),
        L('#risk-metrics > div:nth-child(5)', 'Sortino ratio',
          'Sortino compares return with downside variability.',
          'It focuses the risk comparison on unfavorable returns.',
          'Read Sortino next to Sharpe and compare how each treats variability.',
          'A large gap can reflect upside variability. Both ratios depend on the sample and assumptions.')
      );
      return { ...tour, steps };
    }
    return tour;
  });
}
