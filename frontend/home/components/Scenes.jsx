import React from 'react';

export function SceneHeading({ number, eyebrow, title, children, align = 'left', id }) {
  return <div className={`scene-heading scene-align-${align}`}><span className="scene-number">{number}</span><div><span className="scene-eyebrow">{eyebrow}</span><h2 id={id}>{title}</h2>{children && <p>{children}</p>}</div></div>;
}

export function Brand() {
  return <span className="brand-lockup"><span className="brand-star" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 28 28" fill="none"><path d="m14 2 3 8 9 1-7 6 2 9-7-5-7 5 2-9-7-6 9-1Z" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" /></svg></span><span>STOCKS<span className="brand-ai">AI</span></span></span>;
}

export function Arrow() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export function SceneAction({ children, href, secondary = false }) {
  return <a className={secondary ? 'scene-text-link' : 'scene-button'} href={href}>{children}{!secondary && <Arrow />}</a>;
}
