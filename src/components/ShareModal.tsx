import { useEffect, useState } from 'react';
import { Check, Copy, Link2, X } from 'lucide-react';

interface ShareModalProps {
  open: boolean;
  onClose: () => void;
  name: string;
  shareUrl: string;
  messageText: string;
}

export function ShareModal({
  open,
  onClose,
  name,
  shareUrl,
  messageText,
}: ShareModalProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState(false);

  useEffect(() => {
    if (!open) {
      setCopiedLink(false);
      setCopiedMessage(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const copyText = async (text: string, type: 'link' | 'message') => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    if (type === 'link') {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } else {
      setCopiedMessage(true);
      setTimeout(() => setCopiedMessage(false), 2200);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      onClick={onClose}
    >
      <div
        className="luxury-glass-panel relative w-full max-w-md rounded-xl p-6 sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p
              className="text-xs tracking-[0.22em] text-[#D4AF37]/90 uppercase"
              style={{ fontFamily: 'var(--font-sans)' }}
            >
              Personalized Link
            </p>
            <h3
              id="share-modal-title"
              className="mt-1.5 text-2xl font-semibold text-[#FAF3E0]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Share {name}&apos;s Wish
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#D4AF37]/25 text-[#C2B293] transition-colors hover:border-[#F3D27A]/60 hover:text-[#FAF3E0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="gold-hairline my-5" />

        <p
          className="text-lg leading-relaxed text-[#E7D8B6]"
          style={{ fontFamily: 'var(--font-editorial)' }}
        >
          When your friends open this link and enter their own name, their celebration greeting will arrive signed{' '}
          <span className="font-semibold text-[#FFF1B8]">&ldquo;by {name}&rdquo;</span>.
        </p>

        <div className="mt-5">
          <label
            htmlFor="share-url-input"
            className="mb-2 block text-xs font-medium tracking-[0.12em] text-[#C2B293] uppercase"
          >
            Shareable URL
          </label>
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#D4AF37]/75" />
              <input
                id="share-url-input"
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="luxury-input w-full truncate rounded-lg py-2.5 pl-9 pr-3 text-xs text-[#FAF3E0]"
              />
            </div>
            <button
              type="button"
              onClick={() => copyText(shareUrl, 'link')}
              className="gold-cta-button flex h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-xs font-semibold tracking-wider uppercase whitespace-nowrap"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Link</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => copyText(messageText, 'message')}
            className="gold-outline-button flex h-10 items-center gap-2 rounded-lg px-4 text-xs font-medium tracking-wider uppercase whitespace-nowrap"
          >
            {copiedMessage ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#F3D27A]" />
                <span>Greeting Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-[#D4AF37]" />
                <span>Copy Full Greeting</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
