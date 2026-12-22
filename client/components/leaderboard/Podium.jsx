import React from 'react';

// A decorative podium, separate from the score matrix and its real results.
export function Podium() {
  const id = React.useId();
  const paint = (name) => 'url(#' + id + '-' + name + ')';
  return (
    <svg className="ev-lb-podium" viewBox="0 0 280 150" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id + '-cup'} x1="0" x2=".84" y1="0" y2="1">
          <stop stopColor="#96bdff"/><stop offset=".45" stopColor="#537fff"/><stop offset="1" stopColor="#284dd9"/>
        </linearGradient>
        <linearGradient id={id + '-first'} x2="0" y2="1">
          <stop stopColor="#577cff"/><stop offset="1" stopColor="#2e50ce"/>
        </linearGradient>
        <linearGradient id={id + '-step'} x2="0" y2="1">
          <stop stopColor="var(--lb-step-top)"/><stop offset="1" stopColor="var(--lb-step-base)"/>
        </linearGradient>
      </defs>
      <g fill="currentColor">
        <path d="M71 31Q72 40 80 41Q72 42 71 51Q70 42 62 41Q70 40 71 31M204 58Q205 65 212 66Q205 67 204 74Q203 67 196 66Q203 65 204 58"/>
        <path opacity=".55" d="M193 13Q194 19 199 20Q194 21 193 27Q192 21 187 20Q192 19 193 13M82 82Q83 88 88 89Q83 90 82 96Q81 90 76 89Q81 88 82 82"/>
        <circle cx="95" cy="23" r="2"/><circle cx="218" cy="40" r="2.3"/>
        <circle cx="48" cy="75" r="1.7"/><circle cx="230" cy="103" r="1.8"/>
      </g>
      <path fill="none" stroke="currentColor" strokeLinecap="round" opacity=".45" strokeWidth="3.4"
        d="m73 65-5-3m126 28 5-4m-91-75-2-4m78 62 2-2"/>
      <ellipse cx="140" cy="139" rx="106" ry="5.5" fill="var(--lb-shadow)"/>
      <g fill={paint('step')} stroke="var(--lb-step-line)">
        <rect x="61" y="104" width="60" height="34" rx="5"/>
        <rect x="158" y="112" width="61" height="26" rx="5"/>
      </g>
      <path d="M66 105h46m55 8h47" stroke="white" strokeOpacity=".55" strokeWidth="1.6"/>
      <rect x="110" y="90" width="60" height="49" rx="5" fill={paint('first')}/>
      <rect x="114" y="90" width="52" height="1.5" rx=".75" fill="#9bbcff"/>
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M135 110l6-4v17" stroke="white" strokeWidth="4"/>
        <path d="M81 117.5c1-5.5 11-4.1 8 1.8-1.1 2-5.8 4.5-8 7.7h9m100-6c1.4-3.7 9-3.3 8 1.1-.3 1.6-2.1 2.5-4.1 2.5 5.8 0 5.5 6.5.5 6.5-2.2 0-3.8-.9-4.5-2.2"
          stroke="var(--lb-number)" strokeWidth="2.7"/>
        <path d="M118 26H98q0 23 26 26m38-26h20q0 23-26 26" stroke="#5079f0" strokeWidth="5.5"/>
      </g>
      <path d="M135 56h10v11q0 7 8 10h-26q8-3 8-10z" fill="#3862ed"/>
      <path d="M135 56h10v11l-10-2z" fill="#264dcb"/>
      <path d="M114 18h52v16c0 18-14 29-26 29s-26-11-26-29z" fill={paint('cup')}/>
      <path d="M119 26v9q0 10 7 16" fill="none" stroke="#fff" strokeOpacity=".3" strokeWidth="3" strokeLinecap="round"/>
      <rect x="111" y="16" width="58" height="6.5" rx="3.25" fill="#729aff"/>
      <path d="M140 28l3.7 7.4 8.2 1.2-5.9 5.8 1.4 8.2-7.4-3.9-7.4 3.9 1.4-8.2-5.9-5.8 8.2-1.2z"
        fill="white" stroke="white" strokeLinejoin="round" strokeWidth="1.5"/>
      <rect x="122" y="76" width="36" height="7" rx="3" fill="#4c73f4"/>
      <rect x="118" y="81" width="44" height="5" rx="2.5" fill="#294dbd"/>
    </svg>
  );
}
