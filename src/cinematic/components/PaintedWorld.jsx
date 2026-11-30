import React from 'react';

const skyline = [
  [0, 540, 170, 340], [145, 500, 190, 380], [310, 555, 120, 325], [405, 465, 210, 415], [585, 530, 140, 350], [700, 450, 205, 430], [870, 535, 145, 345], [985, 490, 180, 390], [1140, 530, 170, 350], [1285, 445, 200, 435],
];

function Cloud({ x, y, scale = 1, className = '' }) {
  return <g transform={`translate(${x} ${y}) scale(${scale})`} className={className}>
    <path d="M0 40C35 18 70 21 92 27c12-37 69-39 88-12 32-16 79-2 88 24 38-10 69 0 86 14-38 26-91 30-159 27C117 85 39 75 0 40Z" fill="url(#cloud-wash)" />
    <path d="M7 51c82 19 206 24 325-2-30 26-95 36-159 31C96 81 39 72 7 51Z" fill="url(#cloud-shadow)" opacity=".45" />
  </g>;
}

function Town() {
  return <g id="autumn-town">
    <path d="M0 552Q300 470 540 515T1020 492t480 50v338H0Z" fill="url(#town-ground)" />
    {skyline.map(([x, y, width, height], index) => <g key={index} transform={`translate(${x} ${y})`}>
      <path d={`M0 0h${width}v${height}H0Z`} fill={index % 3 === 0 ? 'url(#plaster-gold)' : 'url(#plaster-cream)'} />
      <path d={`M-14 5 ${width / 2} -65 ${width + 14} 5Z`} fill={index % 2 ? 'url(#roof-terracotta)' : 'url(#roof-slate)'} />
      <path d={`M${width * 0.67} -47h21v-49h-21Z`} fill="url(#roof-terracotta)" />
      {Array.from({ length: Math.min(4, Math.floor(height / 90)) }, (_, floor) => <g key={floor}>
        {[0.21, 0.62].map(position => <g key={position}>
          <rect x={width * position} y={28 + floor * 78} width={width * 0.18} height="42" rx="2" fill="url(#window-light)" stroke="#746558" strokeWidth="3" />
          <path d={`M${width * (position + 0.09)} ${28 + floor * 78}v42M${width * position} ${49 + floor * 78}h${width * 0.18}`} stroke="#746558" strokeWidth="2" />
        </g>)}
      </g>)}
      <path d={`M0 ${height - 8}h${width}`} stroke="#a18b72" strokeWidth="12" />
    </g>)}
    <g transform="translate(60 580)">
      <path d="M40 300Q-5 145 46 0" stroke="#514337" strokeWidth="17" fill="none" />
      <path d="M45 85Q2 70-9 24M41 122q60-18 74-76" stroke="#514337" strokeWidth="9" fill="none" />
      {[[0, 0], [65, 12], [112, 45], [-15, 75], [65, 92], [18, 142]].map(([x, y], index) => <path key={index} transform={`translate(${x} ${y})`} d="M0 50C-28 13 3-17 37 5c32-20 65 15 48 42 24 19-4 47-34 36-12 24-54 9-51-14C-16 71-9 58 0 50Z" fill={index % 2 ? '#b97b38' : '#d79a41'} opacity=".85" />)}
    </g>
    <path d="M730 900Q820 740 970 705t235-130" fill="none" stroke="#b6a28b" strokeWidth="70" opacity=".65" />
    <path d="M730 900Q820 740 970 705t235-130" fill="none" stroke="#d4c0a0" strokeWidth="48" opacity=".65" />
  </g>;
}

export default function PaintedWorld({ progress = 0, reducedMotion = false }) {
  const chapter = Math.min(5, Math.floor(progress * 6));
  const market = Math.max(0, Math.min(1, (progress - 0.12) / 0.18));
  const strategy = Math.max(0, Math.min(1, (progress - 0.32) / 0.16));
  const backtest = Math.max(0, Math.min(1, (progress - 0.5) / 0.17));
  const analysis = Math.max(0, Math.min(1, (progress - 0.67) / 0.17));
  const finale = Math.max(0, Math.min(1, (progress - 0.86) / 0.14));
  return <div className={`painted-world world-chapter-${chapter} ${reducedMotion ? 'world-static' : ''}`} aria-hidden="true">
    <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" className="painted-world-svg">
      <defs>
        <linearGradient id="sky-autumn" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#a2a7b7" /><stop offset=".43" stopColor="#e5c99b" /><stop offset="1" stopColor="#e4ad68" /></linearGradient>
        <linearGradient id="sky-research" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#172131" /><stop offset=".55" stopColor="#343b50" /><stop offset="1" stopColor="#b18360" /></linearGradient>
        <linearGradient id="cloud-wash" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#f7ecd6" stopOpacity=".9" /><stop offset="1" stopColor="#e2d4c5" stopOpacity=".52" /></linearGradient>
        <linearGradient id="cloud-shadow" x1="0" y1="0" x2="1" y2="0"><stop stopColor="#9293a7" stopOpacity=".12" /><stop offset=".65" stopColor="#858aa0" stopOpacity=".7" /><stop offset="1" stopColor="#c7b8b5" stopOpacity=".12" /></linearGradient>
        <linearGradient id="town-ground" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#b5a088" /><stop offset="1" stopColor="#665e5e" /></linearGradient>
        <linearGradient id="plaster-gold" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#e4c58b" /><stop offset=".55" stopColor="#c5a778" /><stop offset="1" stopColor="#b59a78" /></linearGradient>
        <linearGradient id="plaster-cream" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ecd6ae" /><stop offset=".7" stopColor="#c7b69b" /><stop offset="1" stopColor="#ad998b" /></linearGradient>
        <linearGradient id="roof-terracotta" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ab6549" /><stop offset=".5" stopColor="#955746" /><stop offset="1" stopColor="#6f4850" /></linearGradient>
        <linearGradient id="roof-slate" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#686a78" /><stop offset="1" stopColor="#414c5b" /></linearGradient>
        <linearGradient id="window-light" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#f6d18a" /><stop offset=".55" stopColor="#c39d69" /><stop offset="1" stopColor="#627082" /></linearGradient>
        <linearGradient id="market-paper" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#f0dfbb" /><stop offset="1" stopColor="#b6a289" /></linearGradient>
        <linearGradient id="data-light" x1="0" y1="0" x2="1" y2="0"><stop stopColor="#dfab59" stopOpacity="0" /><stop offset=".45" stopColor="#ffe3a0" /><stop offset="1" stopColor="#f5ba5e" stopOpacity=".3" /></linearGradient>
        <radialGradient id="sun-haze"><stop stopColor="#fff1bd" stopOpacity=".65" /><stop offset="1" stopColor="#f8d99b" stopOpacity="0" /></radialGradient>
        <filter id="painted-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".65" numOctaves="3" stitchTiles="stitch" result="noise" /><feColorMatrix type="saturate" values="0" /><feComponentTransfer><feFuncA type="linear" slope=".075" /></feComponentTransfer><feBlend in="SourceGraphic" mode="multiply" /></filter>
        <filter id="soft-watercolor" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".014 .026" numOctaves="2" seed="6" result="noise" /><feDisplacementMap in="SourceGraphic" in2="noise" scale="5" xChannelSelector="R" yChannelSelector="G" /></filter>
        <filter id="trail-glow"><feGaussianBlur stdDeviation="4" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      </defs>
      <rect width="1440" height="900" fill="url(#sky-autumn)" />
      <rect width="1440" height="900" fill="url(#sky-research)" opacity={Math.min(0.87, progress * 0.85) * (1 - finale)} />
      <circle cx="1135" cy="205" r="230" fill="url(#sun-haze)" style={{ transform: `translateY(${progress * 55}px)` }} />
      <g opacity=".55" filter="url(#soft-watercolor)"><Cloud x={-80} y={130} scale={1.45} /><Cloud x={710} y={92} scale={1.6} /><Cloud x={1120} y={350} scale={1.2} /><Cloud x={200} y={360} scale={1.1} /></g>
      <g style={{ transform: `translate(${-progress * 120}px, ${progress * 90}px) scale(${1 + progress * 0.1})`, transformOrigin: 'center bottom', opacity: 1 - market * 0.55 - strategy * 0.3 + finale * 0.85 }}><Town /></g>
      <g className="market-architecture" opacity={market * (1 - finale)} style={{ transform: `translateY(${(1 - market) * 160}px)` }}>
        <path d="M70 740V380l180-140 140 75 160-150 150 120 180-145 170 120 150-95 150 140 160-85v540Z" fill="url(#market-paper)" opacity=".21" />
        <path d="M65 735h1310M65 610h1310M65 485h1310M250 250v485M550 250v485M850 250v485M1150 250v485" stroke="#ecd3a1" strokeOpacity=".17" strokeWidth="2" />
        <path d="M40 780Q410 680 705 640t640-165" fill="none" stroke="#dfb66d" strokeWidth="2" strokeOpacity=".4" />
      </g>
      <g className="strategy-river" opacity={strategy * (1 - finale * 0.4)} style={{ transform: `translateY(${(1 - strategy) * 85}px)` }}>
        <path d="M-70 815C230 815 255 590 535 628s418 5 482-124 216-153 473-185" fill="none" stroke="#d4ac72" strokeOpacity=".16" strokeWidth="56" />
        <path d="M-70 815C230 815 255 590 535 628s418 5 482-124 216-153 473-185" fill="none" stroke="url(#data-light)" strokeWidth="3" filter="url(#trail-glow)" strokeDasharray="14 12" />
        <path d="M800 760V405l180-100 185 96v355Z" fill="#d7c29c" opacity=".19" />
        <path d="M855 460h245M855 525h245M855 590h245M855 655h245" stroke="#ecd3a1" strokeOpacity=".27" strokeWidth="3" />
      </g>
      <g className="backtest-amphitheatre" opacity={backtest * (1 - finale * 0.8)} style={{ transform: `translateY(${(1 - backtest) * 90}px)` }}>
        <path d="M-30 780Q650 510 1470 730V900H-30Z" fill="#172131" opacity=".58" />
        <path d="M90 770Q730 555 1360 725" stroke="#edcc91" strokeOpacity=".2" strokeWidth="2" fill="none" />
        <path d="M90 800Q730 585 1360 755" stroke="#edcc91" strokeOpacity=".13" strokeWidth="2" fill="none" />
      </g>
      <g className="analysis-library" opacity={analysis * (1 - finale)} style={{ transform: `translateY(${(1 - analysis) * 90}px)` }}>
        {[160, 440, 1030].map((x, index) => <g key={x} transform={`translate(${x} 245)`}>
          <path d="M0 0h195v465H0Z" fill="#d5c09b" opacity=".16" />
          <path d="M-12 0h219v18H-12ZM-12 442h219v23H-12Z" fill="#dbc09a" opacity=".3" />
          {[75, 175, 275, 375].map(y => <path key={y} d={`M0 ${y}h195`} stroke="#e8c992" strokeOpacity=".28" strokeWidth="8" />)}
          {Array.from({ length: 10 }, (_, book) => <rect key={book} x={12 + book * 17} y={43 + (book % 3) * 5} width="11" height={35 + (book % 4) * 8} fill={book % 3 === 0 ? '#a47758' : book % 2 ? '#677383' : '#b89c72'} opacity=".5" />)}
        </g>)}
      </g>
      <g opacity={0.15 + Math.sin(progress * Math.PI * 6) ** 8 * 0.72 + finale * 0.2} filter="url(#soft-watercolor)">
        <Cloud x={-220 + progress * 800} y={425 - progress * 60} scale={2.5} />
        <Cloud x={750 - progress * 460} y={560 - progress * 110} scale={2.1} />
      </g>
      <g opacity={finale} style={{ transform: `translateY(${(1 - finale) * 140}px)` }}><Town /></g>
      <rect width="1440" height="900" fill="transparent" filter="url(#painted-grain)" opacity=".75" />
    </svg>
  </div>;
}
