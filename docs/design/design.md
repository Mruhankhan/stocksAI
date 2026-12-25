# AUREON workstation

Use the two user references as the design target. Prioritize the chart and historical results on the terminal, and the rule editor and equity comparison on Backtesting. Leave the homepage's separate cinematic narrative intact.

    Brand   Terminal   Backtesting   Portfolio   Research   Maritime   Data     Search
    Rail    Watchlist        Instrument and candlestick chart            Instrument
            Market overview  Volume, RSI, MACD                           Allocation ring
            Sector tiles     Historical results and benchmark           Correlation
    Feed and freshness       Workspace                                   Version

- Use frontend/styles/tokens.css and the existing aliases. --color-rail #060A12, --color-chart #080F1B, --color-paper #0B1220, --color-paper-2 #101B2B, --color-paper-3 #152235, --color-rule #25344A, --color-rule-2 #A9873D. Panels should read as near black with a blue upper rim, a fine border, 8px corners, gaps of 5–9px and a small highlight on focus.
- --color-accent #F5C451, --color-accent-bright #FFE39A, --color-positive #42DDB5, --color-negative #E85D75, --color-ice #57C8F5, --color-violet #A18BFA, --color-copper #F47758. Use --gold-fill and --gold-glow on the primary action, --active-tab for the selected tab background with a bright gold bottom edge.
- --font-body Geist Variable at 13px for controls and tabular figures, --font-display Space Grotesk Variable at 17–20px for headings and 22–32px for primary values, --font-mono JetBrains Mono Variable selectively for precise numbers. Left-align labels, right-align figures. Avoid all caps except branding and identifiers.
- Shared shell reserves padding on .terminal-app.shell-ready for --aureon-top (52px), --shell-rail-width (68px on desktop), --shell-status-height (28px). Below 960px the rail becomes bottom navigation. Size all contents within the remaining space. Internal scrolling, visible focus, reduced motion, descriptive empty states and larger touch controls are required.
- Scroll dense tables inside their panel. Use sticky row labels and text equivalents for charts. Show provider limitations. No generated financial values.
