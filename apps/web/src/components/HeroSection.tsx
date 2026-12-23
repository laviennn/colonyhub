'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { COLONY_UNITS, localePath, type Dictionary, type Locale } from '@colonyhub/content';
import { HeroClock } from './HeroClock';
import { ctaAnchorProps, usePublicSettings } from '@/components/PublicSettingsProvider';

type HeroSectionProps = {
  locale: Locale;
  dict: Dictionary;
};

type NetworkInformationLike = {
  saveData?: boolean;
  effectiveType?: string;
};

/** Cheap checks only: whether there is a graphics chip is found out later, when the page is idle. */
function mayRunWebGL(): boolean {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const conn = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  if (conn && (conn.saveData || /2g/.test(conn.effectiveType ?? ''))) return false;
  return !(navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2);
}

export function HeroSection({ locale, dict }: HeroSectionProps) {
  const heroCta = usePublicSettings(locale).cta.hero_card;
  const heroRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fallbackRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const hero = heroRef.current;
    const panel = panelRef.current;
    const canvas = canvasRef.current;
    const fallback = fallbackRef.current;
    if (!hero || !panel || !canvas || !fallback) return;
    if (!mayRunWebGL()) return;

    let cancelled = false;
    let cleanupFn: (() => void) | null = null;
    let idleId: number | undefined;
    let timeoutId: number | undefined;

    const init = async () => {
      const { startColony } = await import('@/lib/hero-colony');
      if (cancelled) return;
      cleanupFn = await startColony({ hero, panel, canvas, fallback }, () => cancelled);
      if (cancelled) cleanupFn?.();
    };

    const scheduleInit = () => {
      const idleCb = (window as Partial<Window>).requestIdleCallback;
      if (typeof idleCb === 'function') {
        idleId = idleCb(
          () => {
            init().catch((err) => console.warn('[hero] WebGL enhancement skipped:', err));
          },
          { timeout: 1500 },
        );
      } else {
        timeoutId = window.setTimeout(() => {
          init().catch((err) => console.warn('[hero] WebGL enhancement skipped:', err));
        }, 200);
      }
    };

    if (document.readyState === 'complete') {
      scheduleInit();
    } else {
      window.addEventListener('load', scheduleInit, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener('load', scheduleInit);
      const cancelIdle = (window as Partial<Window>).cancelIdleCallback;
      if (idleId !== undefined && typeof cancelIdle === 'function') {
        cancelIdle(idleId);
      }
      window.clearTimeout(timeoutId);
      cleanupFn?.();
    };
  }, []);

  return (
    <section ref={heroRef} className="hero" id="top" aria-labelledby="hero-title">
      <div className="wrap">
        <p className="hero-word" aria-hidden="true">
          <span className="hw-a">colony</span>
          <span className="hw-b">hub</span>
        </p>

        <div ref={panelRef} className="hero-panel">
          <canvas ref={canvasRef} className="hero-canvas" aria-hidden="true" data-hero-canvas />
          <div className="hp-grid" aria-hidden="true" />

          <nav className="hp-tabs" aria-label={dict.a11y.colonyUnits}>
            {COLONY_UNITS.map((unit, idx) => (
              <Link key={unit.slug} href={localePath(locale, `/services/${unit.slug}`)}>
                <span className="mono">{String(idx + 1).padStart(2, '0')}</span> {unit.name}
              </Link>
            ))}
          </nav>

          <div className="hp-mark" aria-hidden="true">
            <svg ref={fallbackRef} className="mark-dark" data-hero-fallback>
              <use href="#hub-mark" />
            </svg>
          </div>

          <HeroClock ariaLabel={dict.a11y.jakartaTime} />

          <div className="hp-copy">
            <h1 className="hero-title" id="hero-title">
              <span>{dict.hero.l1}</span>
              <span>{dict.hero.l2}</span>
            </h1>
            <p className="hero-lead">{dict.hero.lead}</p>
          </div>

          <div className="hp-card">
            <svg className="hp-card-mark mark-dark" aria-hidden="true">
              <use href="#hub-mark" />
            </svg>
            <div>
              <p className="hp-card-title">{dict.hero.card.t}</p>
              <p className="hp-card-sub">{dict.hero.card.s}</p>
            </div>
            <Link
              className="btn btn--lime"
              {...ctaAnchorProps(heroCta)}
              data-cta-id="hero_consultation_cta"
              data-cta-location="hero_card"
            >
              <span>{heroCta.label}</span>
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path
                  d="M3 8h10M9 4l4 4-4 4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
