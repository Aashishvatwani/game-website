import { CSSProperties, ReactNode, useRef } from 'react';
import './SpotlightCard.css';

interface Props {
  children: ReactNode;
  className?: string;
  glowRgb?: string;
  style?: CSSProperties;
}

export default function SpotlightCard({
  children,
  className = '',
  glowRgb = '16, 185, 129',
  style,
}: Props) {
  const cardRef = useRef<HTMLDivElement>(null);

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--rb-x', `${e.clientX - rect.left}px`);
    el.style.setProperty('--rb-y', `${e.clientY - rect.top}px`);
    el.style.setProperty('--rb-hot', '1');
  };

  const handleLeave = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty('--rb-hot', '0');
  };

  return (
    <div
      ref={cardRef}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      className={`rb-spotlight-card ${className}`}
      style={{ '--rb-glow': glowRgb, ...style } as CSSProperties}
    >
      <div className="rb-spotlight-card__light" aria-hidden="true" />
      <div className="rb-spotlight-card__border" aria-hidden="true" />
      <div className="rb-spotlight-card__content">{children}</div>
    </div>
  );
}
