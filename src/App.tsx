import { FormEvent, MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Music,
  RotateCcw,
  Share2,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BurstShape,
  FireworksCallbacks,
  FireworksController,
  initFireworksScene,
} from './scene/fireworksEngine';
import { celebrationAudio } from './audio/celebrationAudio';
import { GoldenCursor } from './components/GoldenCursor';
import { ShareModal } from './components/ShareModal';

type ExperiencePhase = 'intro' | 'transitioning' | 'celebration';

const WISH_PARAGRAPH =
  'May this New Year bring you unlimited happiness, extraordinary success, beautiful memories and endless opportunities. May all your dreams come true!';

function getInitialParamsFromUrl(): { name: string; from: string } {
  if (typeof window === 'undefined') return { name: '', from: '' };
  const params = new URLSearchParams(window.location.search);
  const name = (params.get('name')?.trim() ?? '').slice(0, 48);
  const from = (params.get('from')?.trim() ?? '').slice(0, 48);
  return { name, from };
}

export function App() {
  const initialParams = useMemo(() => getInitialParamsFromUrl(), []);

  const [phase, setPhase] = useState<ExperiencePhase>(
    initialParams.name ? 'celebration' : 'intro'
  );
  const [nameInput, setNameInput] = useState(initialParams.name);
  const [celebrationName, setCelebrationName] = useState(initialParams.name);
  const senderName = initialParams.from;
  const [inputError, setInputError] = useState('');
  const [musicOn, setMusicOn] = useState(false);
  const [sfxOn, setSfxOn] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [flashKey, setFlashKey] = useState(0);
  const [webglFallback, setWebglFallback] = useState(false);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<FireworksController | null>(null);
  const introStageRef = useRef<HTMLDivElement | null>(null);
  const inputGroupRef = useRef<HTMLFormElement | null>(null);
  const celebrationStageRef = useRef<HTMLDivElement | null>(null);
  const nameLettersRef = useRef<HTMLHeadingElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const audioCallbacksRef = useRef<FireworksCallbacks>({
    onLaunch: (pan: number, scale: number) => {
      celebrationAudio.playLaunch(pan, scale);
    },
    onBurst: (pan: number, scale: number, shape: BurstShape) => {
      celebrationAudio.playBurst(
        pan,
        scale,
        shape === 'spiral' || shape === 'willow' || scale > 1.2
      );
    },
  });

  // Mount Three.js fireworks engine once in dedicated isolated ref container
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const controller = initFireworksScene(
      mountEl,
      audioCallbacksRef,
      () => setWebglFallback(true)
    );
    engineRef.current = controller;

    if (initialParams.name) {
      controller.setCelebrationMode(true);
      setTimeout(() => {
        controller.launchSalvo(4);
      }, 350);
    }

    return () => {
      controller.dispose();
      engineRef.current = null;
      celebrationAudio.dispose();
    };
  }, [initialParams.name]);

  // Smooth GSAP entrance for intro stage
  useEffect(() => {
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (phase === 'intro' && introStageRef.current) {
      const els = introStageRef.current.querySelectorAll('[data-intro-anim]');
      if (prefersReduced) {
        gsap.set(els, { opacity: 1, y: 0, scale: 1 });
        return;
      }
      gsap.fromTo(
        els,
        { opacity: 0, y: 28, scale: 0.96 },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          duration: 0.95,
          stagger: 0.11,
          ease: 'power3.out',
          clearProps: 'transform',
        }
      );
    }
  }, [phase]);

  // Smooth GSAP entrance & letter-by-letter golden animation for celebration stage
  useEffect(() => {
    if (phase !== 'celebration' || !celebrationStageRef.current) return;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const els = celebrationStageRef.current.querySelectorAll('[data-celeb-anim]');
    const letters = nameLettersRef.current?.querySelectorAll('[data-name-char]');

    if (prefersReduced) {
      gsap.set(els, { opacity: 1, y: 0, scale: 1 });
      if (letters) gsap.set(letters, { opacity: 1, y: 0, scale: 1 });
      return;
    }

    gsap.fromTo(
      els,
      { opacity: 0, y: 34, scale: 0.92 },
      {
        opacity: 1,
        y: 0,
        scale: 1,
        duration: 1.05,
        stagger: 0.14,
        ease: 'power4.out',
        clearProps: 'transform',
      }
    );

    if (letters && letters.length > 0) {
      gsap.fromTo(
        letters,
        { opacity: 0, y: 22, scale: 0.72, rotationX: -55 },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          rotationX: 0,
          duration: 0.75,
          delay: 0.25,
          stagger: Math.min(0.055, 0.95 / Math.max(letters.length, 1)),
          ease: 'back.out(1.6)',
        }
      );
    }
  }, [phase, celebrationName]);

  // Keyboard shortcut 'H' for Cinema / Zen Mode toggle when not typing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isInput || shareOpen) return;
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shareOpen]);

  // Global mouse-responsive 3D parallax (direct DOM transform updates — zero React re-renders)
  useEffect(() => {
    const isFine = window.matchMedia?.('(pointer: fine)').matches;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!isFine || reduced) return;

    let rafId = 0;
    let latestNx = 0;
    let latestNy = 0;
    let dirty = false;

    const flush = () => {
      dirty = false;
      engineRef.current?.setPointerTarget(latestNx, -latestNy);
      const rx = -latestNy * 5.2;
      const ry = latestNx * 6.8;
      if (introStageRef.current) {
        introStageRef.current.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
      }
      if (celebrationStageRef.current) {
        celebrationStageRef.current.style.transform = `rotateX(${rx * 0.85}deg) rotateY(${ry * 0.85}deg)`;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      latestNx = (e.clientX / window.innerWidth) * 2 - 1;
      latestNy = (e.clientY / window.innerHeight) * 2 - 1;
      if (!dirty) {
        dirty = true;
        rafId = requestAnimationFrame(flush);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      cancelAnimationFrame(rafId);
    };
  }, []);

  const shareUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const url = new URL(window.location.href);
    url.search = '';
    if (celebrationName) {
      url.searchParams.set('from', celebrationName);
    }
    return url.toString();
  }, [celebrationName]);

  const formattedGreetingText = useMemo(() => {
    const sender = celebrationName || 'Friend';
    return `HAPPY NEW YEAR 2027\n\n${WISH_PARAGRAPH}\n\n— by ${sender}\n\nOpen to enter your name & see your golden 3D fireworks wish: ${shareUrl}`;
  }, [celebrationName, shareUrl]);

  const toggleMusic = useCallback(() => {
    setMusicOn((prev) => {
      const next = !prev;
      celebrationAudio.setMusicEnabled(next);
      return next;
    });
  }, []);

  const toggleSfx = useCallback(() => {
    setSfxOn((prev) => {
      const next = !prev;
      celebrationAudio.setSfxEnabled(next);
      if (next) {
        celebrationAudio.playBurst(0, 0.9, false);
      }
      return next;
    });
  }, []);

  const handleSkyClick = useCallback((e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (
      target.closest('button') ||
      target.closest('input') ||
      target.closest('form') ||
      target.closest('[role="dialog"]') ||
      target.closest('[data-no-firework]')
    ) {
      return;
    }
    const nx = (e.clientX / window.innerWidth) * 2 - 1;
    const ny = -((e.clientY / window.innerHeight) * 2 - 1);
    engineRef.current?.launchAtNormalizedPoint(nx, ny);
  }, []);

  const handleRevealSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = nameInput.trim();
    if (!cleaned) {
      setInputError('Please enter your name to reveal your personalized wish.');
      if (inputGroupRef.current) {
        gsap.fromTo(
          inputGroupRef.current,
          { x: -8 },
          { x: 0, duration: 0.45, ease: 'elastic.out(1, 0.3)' }
        );
      }
      nameInputRef.current?.focus();
      return;
    }

    setInputError('');
    setCelebrationName(cleaned);
    setPhase('transitioning');

    // Keep sender (?from=) in URL if present so refresh preserves "by [sender]"
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('name', cleaned);
      if (senderName) {
        nextUrl.searchParams.set('from', senderName);
      }
      window.history.replaceState({}, '', nextUrl.toString());
    } catch {
      // Ignore history restriction in sandboxed frames
    }

    // Trigger golden flash, supernova explosion, fanfare, and smooth zoom-in
    setFlashKey((k) => k + 1);
    engineRef.current?.triggerRevealExplosion();
    celebrationAudio.playRevealFanfare();

    if (introStageRef.current) {
      gsap.to(introStageRef.current, {
        scale: 1.24,
        opacity: 0,
        duration: 0.72,
        ease: 'power3.in',
        onComplete: () => {
          setPhase('celebration');
        },
      });
    } else {
      window.setTimeout(() => setPhase('celebration'), 680);
    }
  };

  const handleCopyGreeting = async () => {
    try {
      await navigator.clipboard.writeText(formattedGreetingText);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = formattedGreetingText;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2400);
  };

  const handleShareWish = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Happy New Year 2027 — by ${celebrationName}`,
          text: `${WISH_PARAGRAPH}\n\n— by ${celebrationName}\n\nOpen to enter your name:`,
          url: shareUrl,
        });
        return;
      } catch {
        // User cancelled or Web Share blocked in iframe; show luxury share modal
      }
    }
    setShareOpen(true);
  };

  const handleResetToIntro = () => {
    setCopied(false);
    setShareOpen(false);
    setInputError('');
    setDockCollapsed(false);
    setNameInput('');
    engineRef.current?.setCelebrationMode(false);
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('name');
      if (senderName) {
        nextUrl.searchParams.set('from', senderName);
      } else {
        nextUrl.searchParams.delete('from');
      }
      window.history.replaceState({}, '', nextUrl.toString());
    } catch {
      // Ignore sandbox history restriction
    }
    setPhase('intro');
  };

  const handleLaunchSalvo = () => {
    engineRef.current?.launchSalvo(6);
  };

  const nameChars = useMemo(
    () => Array.from(celebrationName || 'Friend'),
    [celebrationName]
  );

  return (
    <div
      onClick={handleSkyClick}
      className="relative h-dvh w-screen overflow-hidden bg-[#050507] text-[#FAF3E0] select-none"
    >
      {/* Layer 0: Deep Obsidian + Subtle Golden Bokeh Horizon (zero mix-blend/mask compositing overhead) */}
      <img
        src="/assets/aistudio/image_512caef8.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 h-full w-full object-cover object-bottom opacity-[0.2]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            'radial-gradient(ellipse 86% 60% at 50% 106%, rgba(155, 106, 22, 0.2) 0%, rgba(5, 5, 7, 0.72) 55%, rgba(5, 5, 7, 0.92) 92%), linear-gradient(180deg, rgba(4, 4, 6, 0.94) 0%, rgba(5, 5, 8, 0.62) 58%, rgba(10, 8, 5, 0.45) 100%)',
        }}
      />
      {/* Fallback dramatic image layer if WebGL is unavailable */}
      {webglFallback && (
        <img
          src="/assets/aistudio/image_9616b4f2.png"
          alt="Golden fireworks lighting the night sky"
          className="pointer-events-none fixed inset-0 z-0 h-full w-full object-cover opacity-55"
        />
      )}

      {/* Layer 1: Live Three.js 3D Fireworks, Confetti & Golden Dust Canvas */}
      <div
        ref={canvasMountRef}
        aria-hidden="true"
        className="fixed inset-0 z-[2] h-full w-full"
      />

      {/* Subtle cinema radial vignette so center golden typography stays crisp */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[3]"
        style={{
          background:
            'radial-gradient(ellipse 68% 62% at 50% 48%, rgba(5, 5, 7, 0.42) 0%, rgba(5, 5, 7, 0.14) 65%, rgba(5, 5, 7, 0.56) 100%)',
        }}
      />

      {/* Layer 2: Reveal Supernova Flash Overlay */}
      {flashKey > 0 && (
        <div
          key={flashKey}
          aria-hidden="true"
          className="reveal-flash pointer-events-none fixed inset-0 z-[4]"
          style={{
            background:
              'radial-gradient(circle at 50% 48%, rgba(255, 245, 200, 0.85) 0%, rgba(228, 178, 62, 0.4) 36%, rgba(5, 5, 7, 0) 76%)',
          }}
        />
      )}

      {/* Layer 3: Golden Cursor-Following Glow & Sparkles */}
      <GoldenCursor />

      {/* Layer 4: Minimal Unobtrusive Main Stage */}
      <main
        className="relative z-10 flex h-full w-full flex-col items-center justify-center px-5 pb-24 pt-10 sm:px-8"
        style={{ perspective: '1200px' }}
      >
        {/* Subtle Corner Brand Mark */}
        <header className="pointer-events-none fixed left-0 right-0 top-0 z-20 flex items-center justify-between px-5 py-5 sm:px-8">
          <span
            className="text-sm font-semibold tracking-[0.26em] text-[#E6C979]/85 uppercase whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            MMXXVII
          </span>
          <span className="hidden text-xs tracking-[0.18em] text-[#C2B293]/75 sm:inline whitespace-nowrap shrink-0">
            Click anywhere in the sky to launch fireworks
          </span>
        </header>

        {/* FIRST SCREEN: INTRO ENTRY */}
        {(phase === 'intro' || phase === 'transitioning') && (
          <div
            ref={introStageRef}
            className="flex w-full max-w-4xl flex-col items-center text-center"
            style={{
              transformStyle: 'preserve-3d',
              willChange: 'transform',
              transition: 'transform 140ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <p
              data-intro-anim
              className="mb-4 text-xs font-medium tracking-[0.34em] text-[#E8CD82]/90 uppercase sm:text-sm"
              style={{ fontFamily: 'var(--font-sans)' }}
            >
              Midnight Celebration · December 31
            </p>

            <h1
              data-intro-anim
              className="flex flex-col items-center leading-[1.02] tracking-[0.06em]"
              style={{ textWrap: 'balance' }}
            >
              <span
                data-text="Welcome to"
                className="gold-text-3d-hero text-[clamp(2.35rem,6.6vw,5.4rem)] font-bold uppercase"
              >
                Welcome to
              </span>
              <span
                data-text="2027"
                className="gold-year-3d reflection-stage mt-1 text-[clamp(4.4rem,13.5vw,9.4rem)] font-extrabold leading-[0.88] tracking-[0.1em]"
              >
                2027
              </span>
            </h1>

            <p
              data-intro-anim
              className="mt-7 max-w-xl text-[clamp(1.35rem,2.8vw,2rem)] font-normal italic tracking-[0.02em] text-[#F4E6C4]/95"
              style={{ fontFamily: 'var(--font-editorial)' }}
            >
              Make This New Year Magical
            </p>

            {senderName && (
              <p
                data-intro-anim
                className="mt-2.5 text-sm font-medium tracking-[0.16em] text-[#F3D27A] uppercase sm:text-base"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Shared by {senderName}
              </p>
            )}

            <form
              ref={inputGroupRef}
              data-intro-anim
              onSubmit={handleRevealSubmit}
              data-no-firework
              className="luxury-glass-panel mt-8 w-full max-w-md rounded-2xl p-5 sm:p-6"
              noValidate
            >
              <label htmlFor="visitor-name-input" className="sr-only">
                Enter Your Name
              </label>
              <div className="flex flex-col gap-3.5">
                <input
                  ref={nameInputRef}
                  id="visitor-name-input"
                  type="text"
                  maxLength={48}
                  autoComplete="off"
                  placeholder="Enter Your Name"
                  value={nameInput}
                  onChange={(e) => {
                    setNameInput(e.target.value);
                    if (inputError) setInputError('');
                  }}
                  disabled={phase === 'transitioning'}
                  className="luxury-input h-13 w-full rounded-xl px-5 text-center text-base font-medium tracking-[0.06em] text-[#FAF3E0] placeholder:text-[#B9A782]/70 sm:text-lg"
                  style={{ fontFamily: 'var(--font-display)' }}
                />

                {inputError && (
                  <p
                    role="alert"
                    className="text-xs font-medium text-[#F6C46A]"
                  >
                    {inputError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={phase === 'transitioning'}
                  className="gold-cta-button flex h-13 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-6 text-sm font-bold tracking-[0.18em] uppercase whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFF0B5] disabled:opacity-70"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  <span>Reveal My Wish ✨</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* PERSONALIZED CELEBRATION SCREEN */}
        {phase === 'celebration' && !dockCollapsed && (
          <div
            ref={celebrationStageRef}
            className="flex w-full max-w-5xl flex-col items-center text-center"
            style={{
              transformStyle: 'preserve-3d',
              willChange: 'transform',
              transition: 'transform 140ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <h1
              data-celeb-anim
              className="flex flex-col items-center leading-[0.98]"
              style={{ textWrap: 'balance' }}
            >
              <span
                data-text="Happy New Year"
                className="gold-text-3d-hero text-[clamp(2.25rem,6.8vw,5.4rem)] font-bold tracking-[0.09em] uppercase"
              >
                Happy New Year
              </span>
              <span
                data-text="2027"
                className="gold-year-3d reflection-stage mt-1 text-[clamp(3.9rem,11.5vw,8.2rem)] font-extrabold leading-[0.88] tracking-[0.14em]"
              >
                2027
              </span>
            </h1>

            <section
              data-celeb-anim
              data-no-firework
              aria-label="Personalized New Year Greeting"
              className="luxury-glass-panel mt-7 w-full max-w-2xl rounded-2xl px-6 py-6 sm:mt-8 sm:px-10 sm:py-8"
            >
              <p
                className="text-xs font-medium tracking-[0.26em] text-[#D4AF37]/85 uppercase"
                style={{ fontFamily: 'var(--font-sans)' }}
              >
                A Wish Crafted For You
              </p>

              <h2
                ref={nameLettersRef}
                className="mt-2.5 flex flex-wrap items-center justify-center text-[clamp(1.75rem,4.6vw,3.1rem)] font-bold leading-tight tracking-[0.06em]"
                style={{ perspective: '700px' }}
              >
                <span className="gold-name-glow mr-2.5 inline-block">Dear</span>
                <span className="inline-flex flex-wrap justify-center">
                  {nameChars.map((ch, idx) => (
                    <span
                      key={`${ch}-${idx}`}
                      data-name-char
                      className="gold-name-glow inline-block"
                      style={{
                        whiteSpace: ch === ' ' ? 'pre' : 'normal',
                      }}
                    >
                      {ch}
                    </span>
                  ))}
                  <span
                    data-name-char
                    className="gold-name-glow inline-block"
                  >
                    !
                  </span>
                </span>
              </h2>

              <div className="gold-hairline mx-auto my-4 w-36 sm:my-5" />

              <p
                className="mx-auto max-w-xl text-[clamp(1.18rem,2.35vw,1.6rem)] font-normal leading-[1.6] text-[#F5EAD0]/95"
                style={{ fontFamily: 'var(--font-editorial)' }}
              >
                &ldquo;{WISH_PARAGRAPH}&rdquo;
              </p>

              {senderName && (
                <p
                  className="mt-4 text-lg font-semibold italic tracking-[0.06em] text-[#F5D274] sm:text-xl"
                  style={{ fontFamily: 'var(--font-editorial)' }}
                >
                  &mdash; by{' '}
                  <span
                    className="font-bold not-italic tracking-[0.09em] text-[#FFF3C4]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {senderName}
                  </span>
                </p>
              )}

              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleCopyGreeting}
                  className="gold-cta-button flex h-11 cursor-pointer items-center gap-2 rounded-xl px-5 text-xs font-bold tracking-[0.14em] uppercase whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFF0B5]"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4" />
                      <span>Greeting Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>Copy Greeting</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleShareWish}
                  className="gold-outline-button flex h-11 cursor-pointer items-center gap-2 rounded-xl px-5 text-xs font-semibold tracking-[0.14em] uppercase whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                >
                  <Share2 className="h-4 w-4 text-[#E6C468]" />
                  <span>Share Wish</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetToIntro}
                  className="gold-outline-button flex h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-medium tracking-[0.12em] uppercase whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-[#D4AF37]" />
                  <span>New Name</span>
                </button>
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Collapsible Bottom Control Dock (zero side-panel clutter, unobstructed sky) */}
      <div
        data-no-firework
        className="fixed bottom-4 left-1/2 z-30 flex flex-col items-center transition-transform duration-300 sm:bottom-5"
        style={{
          transform: dockCollapsed
            ? 'translate(-50%, calc(100% - 34px))'
            : 'translate(-50%, 0)',
          maxWidth: 'min(940px, 95vw)',
        }}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          aria-expanded={!dockCollapsed}
          aria-label={dockCollapsed ? 'Show celebration controls' : 'Hide controls for full-screen view'}
          className="luxury-glass-dock mb-1.5 flex h-7 cursor-pointer items-center gap-1.5 rounded-t-lg border-b-0 px-3.5 text-[11px] font-medium tracking-[0.12em] text-[#DEC584] uppercase whitespace-nowrap transition-colors hover:text-[#FFF3C4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span>{phase === 'celebration' ? 'Show Wish & Controls' : 'Show Controls'}</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span>{phase === 'celebration' ? 'Cinema View' : 'Hide Controls'}</span>
            </>
          )}
        </button>

        <nav
          aria-label="Celebration controls"
          className="luxury-glass-dock flex items-center gap-1.5 rounded-xl px-2 py-1.5 sm:gap-2 sm:px-3 sm:py-2"
        >
          <button
            type="button"
            onClick={toggleMusic}
            aria-pressed={musicOn}
            className={`flex h-10 cursor-pointer items-center gap-2 rounded-lg px-3 text-xs font-medium tracking-[0.08em] uppercase whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] ${
              musicOn
                ? 'bg-[#D4AF37]/24 text-[#FFF3C4] ring-1 ring-[#E8C872]/55'
                : 'text-[#C2B293] hover:bg-white/5 hover:text-[#FAF3E0]'
            }`}
          >
            <Music className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">{musicOn ? 'Music On' : 'Music Off'}</span>
          </button>

          <button
            type="button"
            onClick={toggleSfx}
            aria-pressed={sfxOn}
            className={`flex h-10 cursor-pointer items-center gap-2 rounded-lg px-3 text-xs font-medium tracking-[0.08em] uppercase whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] ${
              sfxOn
                ? 'bg-[#D4AF37]/24 text-[#FFF3C4] ring-1 ring-[#E8C872]/55'
                : 'text-[#C2B293] hover:bg-white/5 hover:text-[#FAF3E0]'
            }`}
          >
            {sfxOn ? (
              <Volume2 className="h-4 w-4 shrink-0" />
            ) : (
              <VolumeX className="h-4 w-4 shrink-0" />
            )}
            <span className="hidden sm:inline">
              {sfxOn ? 'Fireworks SFX' : 'SFX Off'}
            </span>
          </button>

          <div className="h-5 w-px bg-[#D4AF37]/25" aria-hidden="true" />

          <button
            type="button"
            onClick={handleLaunchSalvo}
            className="flex h-10 cursor-pointer items-center gap-2 rounded-lg px-3 text-xs font-medium tracking-[0.08em] text-[#F2D37A] uppercase whitespace-nowrap transition-colors hover:bg-[#D4AF37]/16 hover:text-[#FFF6D6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>Launch Burst</span>
          </button>

          {phase === 'celebration' && (
            <>
              <div className="h-5 w-px bg-[#D4AF37]/25" aria-hidden="true" />
              <button
                type="button"
                onClick={handleShareWish}
                className="flex h-10 cursor-pointer items-center gap-2 rounded-lg px-3 text-xs font-medium tracking-[0.08em] text-[#FAF3E0] uppercase whitespace-nowrap transition-colors hover:bg-[#D4AF37]/16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
              >
                <Share2 className="h-4 w-4 shrink-0 text-[#E6C468]" />
                <span className="hidden sm:inline">Share</span>
              </button>
            </>
          )}
        </nav>
      </div>

      {/* Share Modal Fallback */}
      <ShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        name={celebrationName || 'Friend'}
        shareUrl={shareUrl}
        messageText={formattedGreetingText}
      />
    </div>
  );
}

export default App;
