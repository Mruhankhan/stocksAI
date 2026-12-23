import React from 'react';

export function SceneHeading({ number, eyebrow, title, children, align = 'left', id }) {
  return <div className={`scene-heading scene-align-${align}`}><span className="scene-number">{number}</span><div><span className="scene-eyebrow">{eyebrow}</span><h2 id={id}>{title}</h2>{children && <p>{children}</p>}</div></div>;
}

export function Brand() {
  return <span className="brand-lockup" aria-label="stocksAI AUREON"><span className="brand-mark" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 34 34"><path fill="currentColor" d="M2 30V19l8-3v14zm11 0V11l8-3v22zm11 0V5l8-3v28z" /></svg></span><span className="brand-name">stocks<b>AI</b><small>AUREON</small></span></span>;
}

export function Arrow() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export function SceneAction({ children, href, secondary = false }) {
  return <a className={secondary ? 'scene-text-link' : 'scene-button'} href={href}>{children}{!secondary && <Arrow />}</a>;
}
