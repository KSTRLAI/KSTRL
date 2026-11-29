import React, { useId } from 'react';

// Default profile picture: a gray person silhouette on a light gray circle.
export default function Avatar({ size = 28 }) {
  const id = 'av' + useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <span className="avatar avatar-default" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 40 40" width={size} height={size}>
        <defs><clipPath id={id}><circle cx="20" cy="20" r="20" /></clipPath></defs>
        <circle cx="20" cy="20" r="20" fill="#cccccc" />
        <g clipPath={`url(#${id})`} fill="#656565">
          <ellipse cx="20" cy="15.6" rx="5.6" ry="6.2" />
          <path d="M7.5 36.5c0-7.2 5.6-11.6 12.5-11.6s12.5 4.4 12.5 11.6V42h-25z" />
        </g>
      </svg>
    </span>
  );
}
