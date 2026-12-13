'use client';

import { useEffect, useRef, useState } from 'react';
import type { Dictionary, Locale } from '@colonyhub/content';
import { ctaAnchorProps, usePublicSettings } from '@/components/PublicSettingsProvider';

type FloatingChatProps = {
  dict: Dictionary;
  locale: Locale;
};

/**
 * Floating chat (mobile only): opens WhatsApp with a language-aware default message.
 * Number, label and message come from the published Site Settings ('floating_chat' slot); the
 * old NEXT_PUBLIC_WHATSAPP_NUMBER override was removed so there is one source of truth.
 */
export function FloatingChat({ dict, locale }: FloatingChatProps) {
  const chat = usePublicSettings(locale).cta.floating_chat;
  const [shown, setShown] = useState(false);
  const [compact, setCompact] = useState(false);
  const compactTimerRef = useRef<number | undefined>(undefined);
  const wasShownRef = useRef(false);


  useEffect(() => {
    const heroEl = document.querySelector('.hero');
    const contactEl = document.getElementById('contact');
    const footerEl = document.querySelector('.site-footer');
    if (!heroEl) return;

    let pastHero = false;
    let nearEnd = false;
    const endTargets = [contactEl, footerEl].filter((el): el is Element => el !== null);

    const sync = () => {
      const nextShown = pastHero && !nearEnd;
      if (nextShown && !wasShownRef.current) {
        setCompact(false);
        window.clearTimeout(compactTimerRef.current);
        compactTimerRef.current = window.setTimeout(() => setCompact(true), 3200);
      }
      wasShownRef.current = nextShown;
      setShown(nextShown);
    };

    const heroObs = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      pastHero = !entry.isIntersecting && entry.boundingClientRect.top < 0;
      sync();
    });
    heroObs.observe(heroEl);

    const endObs = new IntersectionObserver((entries) => {
      nearEnd =
        entries.some((e) => e.isIntersecting) ||
        endTargets.some((t) => t.getBoundingClientRect().top < window.innerHeight);
      sync();
    });
    endTargets.forEach((t) => endObs.observe(t));

    return () => {
      heroObs.disconnect();
      endObs.disconnect();
      window.clearTimeout(compactTimerRef.current);
    };
  }, []);

  return (
    <a
      className={`chat-fab${shown ? ' is-shown' : ''}${compact ? ' is-compact' : ''}`}
      {...ctaAnchorProps(chat)}
      tabIndex={shown ? 0 : -1}
      aria-hidden={!shown}
      aria-label={dict.a11y.chatWhatsApp}
      data-cta-id="floating_whatsapp_fab"
      data-cta-location="floating_fab"
    >
      <span className="chat-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path
            d="M4.5 18.5 5.6 15A7.5 7.5 0 1 1 9 18.4Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path
            d="M9 10.5h6M9 13.5h3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
        <i className="chat-dot" />
      </span>
      <span className="chat-label">
        <span>{chat.label}</span>
      </span>
    </a>
  );
}
