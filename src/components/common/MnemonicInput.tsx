import { useState, useCallback, useRef } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { isPhraseLength, PHRASE_LENGTHS, splitPhrase, type PhraseLength } from '@/lib/recoveryPhrase';

interface MnemonicInputProps {
  onSubmit: (words: string[], walletName: string) => void;
  isProcessing: boolean;
  defaultWalletName?: string;
  /** If true, the first word input gets autoFocus */
  autoFocus?: boolean;
  submitLabel?: string;
  processingLabel?: string;
}

export function MnemonicInput({
  onSubmit,
  isProcessing,
  defaultWalletName = 'default',
  autoFocus = true,
  submitLabel = 'Import Wallet',
  processingLabel = 'Importing Wallet...',
}: MnemonicInputProps) {
  const [words, setWords] = useState<string[]>(Array(12).fill(''));
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [walletName, setWalletName] = useState(defaultWalletName);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const allWordsFilled = words.every((w) => w.trim().length > 0);
  const nameValid = walletName.trim().length >= 1 && walletName.trim().length <= 32;
  const canSubmit = allWordsFilled && nameValid && !isProcessing;

  const setWord = useCallback((index: number, value: string) => {
    setWords((prev) => {
      const next = [...prev];
      next[index] = value.toLowerCase().trim();
      return next;
    });
  }, []);

  const setLength = useCallback((length: PhraseLength) => {
    setWords((prev) => Array.from({ length }, (_, i) => prev[i] ?? ''));
    setPasteError(null);
  }, []);

  const handlePaste = useCallback((e: React.ClipboardEvent<HTMLInputElement>) => {
    const pastedWords = splitPhrase(e.clipboardData.getData('text'));
    if (pastedWords.length < 2) return;

    e.preventDefault();
    // Part of a phrase can be a valid phrase for a different wallet, so a
    // paste is taken whole or not at all.
    if (!isPhraseLength(pastedWords.length)) {
      setPasteError(`A recovery phrase has 12 or 24 words. You pasted ${pastedWords.length}.`);
      return;
    }
    setPasteError(null);
    setWords(pastedWords);
    document.getElementById('import-wallet-name')?.focus();
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
      if (e.key === 'Tab' && !e.shiftKey && index === words.length - 1) {
        // Let default Tab move to wallet name
        return;
      }
      if (e.key === 'Enter' || (e.key === ' ' && words[index].trim().length > 0)) {
        e.preventDefault();
        if (index < words.length - 1) {
          inputRefs.current[index + 1]?.focus();
        } else {
          document.getElementById('import-wallet-name')?.focus();
        }
      }
      if (e.key === 'Backspace' && words[index] === '' && index > 0) {
        e.preventDefault();
        inputRefs.current[index - 1]?.focus();
      }
    },
    [words]
  );

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (canSubmit) {
        onSubmit(
          words.map((w) => w.trim()),
          walletName.trim()
        );
      }
    },
    [canSubmit, words, walletName, onSubmit]
  );

  return (
    <form onSubmit={handleSubmit}>
      <div className="flex justify-center gap-2 mb-3" role="group" aria-label="Recovery phrase length">
        {PHRASE_LENGTHS.map((length) => (
          <Button
            key={length}
            type="button"
            size="sm"
            variant={words.length === length ? 'default' : 'outline'}
            aria-pressed={words.length === length}
            disabled={isProcessing}
            onClick={() => setLength(length)}
          >
            {length} words
          </Button>
        ))}
      </div>

      {/* Mnemonic grid */}
      <div className="chamfered-border-wrap mb-4 sm:mb-5 max-h-[560px]:mb-3">
        <div className="chamfered p-3 sm:p-4 max-h-[560px]:p-2 bg-card">
          <div className="grid grid-cols-2 min-[520px]:grid-cols-3 gap-2 max-h-[560px]:gap-1.5">
            {words.map((word, index) => (
              <div
                key={index}
                className="flex items-center gap-1.5"
              >
                <span className="text-xs text-foreground-muted w-5 text-right font-mono shrink-0">
                  {index + 1}.
                </span>
                <input
                  ref={(el) => { inputRefs.current[index] = el; }}
                  type="text"
                  value={word}
                  onChange={(e) => setWord(index, e.target.value)}
                  onPaste={handlePaste}
                  onKeyDown={(e) => handleKeyDown(e, index)}
                  autoFocus={autoFocus && index === 0}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  disabled={isProcessing}
                  className={`
                    w-full chamfered-sm px-2 py-2 max-h-[560px]:py-1.5 bg-background border font-mono text-sm
                    transition-all focus:outline-hidden focus:ring-1 focus:ring-accent/50
                    ${word.trim()
                      ? 'border-accent/30 text-foreground'
                      : 'border-border/50 text-foreground'
                    }
                    focus:border-accent
                    placeholder:text-foreground-muted
                  `}
                  placeholder={`word ${index + 1}`}
                />
              </div>
            ))}
          </div>

          {/* Paste hint */}
          <p className="mt-3 max-h-[560px]:mt-2 text-center text-xs text-foreground-muted">
            Tip: Paste your full phrase into any field to auto-fill all words
          </p>
          {pasteError && (
            <p role="alert" className="mt-2 flex items-center justify-center gap-1 text-xs text-destructive">
              <AlertCircle className="h-3 w-3" />
              {pasteError}
            </p>
          )}
        </div>
      </div>

      {/* Wallet Name */}
      <div className="mb-4 sm:mb-6 max-h-[560px]:mb-3">
        <label className="block text-sm font-medium mb-2 text-foreground-muted">
          Wallet Name
        </label>
        <input
          id="import-wallet-name"
          type="text"
          value={walletName}
          onChange={(e) => setWalletName(e.target.value)}
          disabled={isProcessing}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          className="w-full chamfered-sm px-4 py-3 max-h-[560px]:py-2 bg-card border border-border transition-all focus:outline-hidden focus:ring-2 focus:ring-accent/50 focus:border-accent"
          placeholder="default"
        />
      </div>

      {/* Submit button */}
      <button
        type="submit"
        disabled={!canSubmit}
        className={`
          w-full chamfered py-3 sm:py-4 max-h-[560px]:py-2.5 font-medium text-base sm:text-lg transition-all duration-300
          flex items-center justify-center gap-3
          ${canSubmit
            ? 'bg-linear-to-r from-accent to-primary text-primary-foreground hover:shadow-glow hover:scale-[1.01]'
            : 'bg-muted/20 text-foreground-muted cursor-not-allowed'
          }
        `}
      >
        {isProcessing ? (
          <>
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>{processingLabel}</span>
          </>
        ) : (
          <span>{submitLabel}</span>
        )}
      </button>
    </form>
  );
}
