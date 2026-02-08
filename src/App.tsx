import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "./utils/cn";

type ThemeId = "icons" | "numbers" | "letters";
type DifficultyId = "easy" | "medium" | "hard";

type LeaderboardEntry = {
  id: string;
  name: string;
  difficulty: DifficultyId;
  moves: number;
  seconds: number;
  date: string;
};

type Card = {
  id: number; // unique per card instance
  value: string;
};

const THEMES: Record<ThemeId, { name: string; palette: string; values: string[] }> = {
  icons: {
    name: "Icons",
    palette:
      "from-indigo-500 via-sky-500 to-emerald-400 bg-[radial-gradient(circle_at_top,_#ffffff33,_transparent_60%)]",
    values: [
      "★",
      "◆",
      "❤",
      "♣",
      "☀",
      "☾",
      "☁",
      "♫",
      "✿",
      "☕",
      "⚑",
      "⚡",
      "☘",
      "❖",
      "✦",
      "♠",
    ],
  },
  numbers: {
    name: "Numbers",
    palette:
      "from-rose-500 via-orange-400 to-amber-300 bg-[radial-gradient(circle_at_top,_#ffffff33,_transparent_60%)]",
    values: [
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
      "11",
      "12",
      "13",
      "14",
      "15",
      "16",
    ],
  },
  letters: {
    name: "Letters",
    palette:
      "from-violet-500 via-fuchsia-500 to-cyan-400 bg-[radial-gradient(circle_at_top,_#ffffff33,_transparent_60%)]",
    values: [
      "A",
      "B",
      "C",
      "D",
      "E",
      "F",
      "G",
      "H",
      "I",
      "J",
      "K",
      "L",
      "M",
      "N",
      "O",
      "P",
    ],
  },
};

const DIFFICULTIES: Record<
  DifficultyId,
  {
    name: string;
    pairs: number;
    cols: 4 | 6;
    previewMs: number; // show all cards at start
    mismatchMs: number; // how long mismatched cards stay revealed
  }
> = {
  easy: { name: "Easy", pairs: 8, cols: 4, previewMs: 1400, mismatchMs: 900 },
  medium: { name: "Medium", pairs: 12, cols: 6, previewMs: 0, mismatchMs: 850 },
  hard: { name: "Hard", pairs: 16, cols: 6, previewMs: 0, mismatchMs: 700 },
};

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function createShuffledDeck(theme: ThemeId, difficulty: DifficultyId): Card[] {
  const { pairs } = DIFFICULTIES[difficulty];
  const values = THEMES[theme].values.slice(0, pairs);
  const base: Card[] = values.flatMap((value, i) => [
    { id: i * 2, value },
    { id: i * 2 + 1, value },
  ]);
  return shuffle(base);
}

function formatTime(seconds: number) {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0");
  const s = (seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

const LEADERBOARD_KEY = "memoryGameLeaderboard";

function loadLeaderboard(): LeaderboardEntry[] {
  try {
    const stored = localStorage.getItem(LEADERBOARD_KEY);
    if (stored) return JSON.parse(stored) as LeaderboardEntry[];
  } catch {
    // ignore
  }
  return [];
}

function saveLeaderboard(entries: LeaderboardEntry[]) {
  localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(entries));
}

function generateId(): string {
  return Math.random().toString(36).substring(2, 9) + Date.now().toString(36);
}

export function App() {
  const [theme, setTheme] = useState<ThemeId>("icons");
  const [difficulty, setDifficulty] = useState<DifficultyId>("easy");

  const [deck, setDeck] = useState<Card[]>(() => createShuffledDeck("icons", "easy"));
  const [flipped, setFlipped] = useState<number[]>([]); // indices
  const [matched, setMatched] = useState<Set<number>>(() => new Set()); // card ids

  const [moves, setMoves] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [running, setRunning] = useState(false);

  const [locked, setLocked] = useState(false);
  const [previewActive, setPreviewActive] = useState(false);

  const previewTimeoutRef = useRef<number | null>(null);
  const flipTimeoutRef = useRef<number | null>(null);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const stored = localStorage.getItem("darkMode");
    if (stored !== null) return stored === "true";
    return window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ?? false;
  });

  // Leaderboard state
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(() => loadLeaderboard());
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showSaveScore, setShowSaveScore] = useState(false);
  const [playerName, setPlayerName] = useState("");
  const [scoreSaved, setScoreSaved] = useState(false);
  const [leaderboardFilter, setLeaderboardFilter] = useState<DifficultyId | "all">("all");
  const [nameCollision, setNameCollision] = useState<LeaderboardEntry | null>(null);

  const isGameComplete = deck.length > 0 && matched.size === deck.length;

  const finalizeSave = useCallback((overwriteId?: string) => {
    if (!playerName.trim() || scoreSaved) return;

    const entry: LeaderboardEntry = {
      id: overwriteId || generateId(),
      name: playerName.trim(),
      difficulty,
      moves,
      seconds,
      date: new Date().toISOString(),
    };

    let updated = [...leaderboard];
    if (overwriteId) {
      updated = updated.filter(e => e.id !== overwriteId);
    }
    updated.push(entry);

    updated.sort((a, b) => {
      // Sort by difficulty (hard > medium > easy), then by moves, then by time
      const diffOrder = { hard: 0, medium: 1, easy: 2 };
      if (diffOrder[a.difficulty] !== diffOrder[b.difficulty]) {
        return diffOrder[a.difficulty] - diffOrder[b.difficulty];
      }
      if (a.moves !== b.moves) return a.moves - b.moves;
      return a.seconds - b.seconds;
    });

    // Keep top 50 entries
    const trimmed = updated.slice(0, 50);
    setLeaderboard(trimmed);
    saveLeaderboard(trimmed);
    setScoreSaved(true);
    setShowSaveScore(false);
    setShowLeaderboard(true);
    setNameCollision(null);
  }, [playerName, scoreSaved, difficulty, moves, seconds, leaderboard]);

  const saveScore = useCallback(() => {
    if (!playerName.trim() || scoreSaved) return;

    // Check for collision in the same difficulty
    const existing = leaderboard.find(
      (e) =>
        e.name.toLowerCase() === playerName.trim().toLowerCase() &&
        e.difficulty === difficulty
    );

    if (existing) {
      setNameCollision(existing);
    } else {
      finalizeSave();
    }
  }, [playerName, scoreSaved, difficulty, leaderboard, finalizeSave]);

  const clearLeaderboard = () => {
    setLeaderboard([]);
    saveLeaderboard([]);
  };

  // Apply dark mode class and persist
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (darkMode) document.documentElement.classList.add("dark");
    else document.documentElement.classList.remove("dark");
    localStorage.setItem("darkMode", String(darkMode));
  }, [darkMode]);

  // Timer
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [running]);

  // Stop timer on completion and show save score modal
  useEffect(() => {
    if (deck.length > 0 && matched.size === deck.length) {
      setRunning(false);
      setLocked(false);
      setPreviewActive(false);
      // Show save score modal after a short delay
      setTimeout(() => {
        if (!scoreSaved) {
          setShowSaveScore(true);
        }
      }, 600);
    }
  }, [matched, deck.length, scoreSaved]);

  // Preview on Easy (or any difficulty configured with previewMs)
  useEffect(() => {
    if (previewTimeoutRef.current) window.clearTimeout(previewTimeoutRef.current);

    const { previewMs } = DIFFICULTIES[difficulty];
    if (previewMs <= 0) {
      setPreviewActive(false);
      return;
    }

    // Only preview at the start of a fresh board.
    setPreviewActive(true);
    setLocked(true);
    previewTimeoutRef.current = window.setTimeout(() => {
      setPreviewActive(false);
      setLocked(false);
    }, previewMs);

    return () => {
      if (previewTimeoutRef.current) window.clearTimeout(previewTimeoutRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deck]);

  // Cleanup flip timeout on unmount
  useEffect(() => {
    return () => {
      if (flipTimeoutRef.current) window.clearTimeout(flipTimeoutRef.current);
      if (previewTimeoutRef.current) window.clearTimeout(previewTimeoutRef.current);
    };
  }, []);

  const formattedTime = useMemo(() => formatTime(seconds), [seconds]);

  const progress = useMemo(() => {
    if (deck.length === 0) return 0;
    return (matched.size / deck.length) * 100;
  }, [matched.size, deck.length]);

  const pairsFound = matched.size / 2;
  const totalPairs = DIFFICULTIES[difficulty].pairs;

  const resetGame = (opts?: { nextTheme?: ThemeId; nextDifficulty?: DifficultyId }) => {
    const nextTheme = opts?.nextTheme ?? theme;
    const nextDifficulty = opts?.nextDifficulty ?? difficulty;

    if (flipTimeoutRef.current) window.clearTimeout(flipTimeoutRef.current);
    if (previewTimeoutRef.current) window.clearTimeout(previewTimeoutRef.current);

    setTheme(nextTheme);
    setDifficulty(nextDifficulty);

    setDeck(createShuffledDeck(nextTheme, nextDifficulty));
    setFlipped([]);
    setMatched(new Set());

    setMoves(0);
    setSeconds(0);
    setRunning(false);

    setLocked(false);
    setPreviewActive(false);
    setScoreSaved(false);
    setPlayerName("");
    setShowSaveScore(false);
    setNameCollision(null);
  };

  const handleCardClick = (index: number) => {
    if (locked || previewActive) return;
    const card = deck[index];
    if (!card) return;

    if (matched.has(card.id)) return;
    if (flipped.includes(index)) return;

    if (!running && moves === 0 && flipped.length === 0) {
      setRunning(true);
    }

    const nextFlipped = [...flipped, index];
    setFlipped(nextFlipped);

    if (nextFlipped.length !== 2) return;

    setLocked(true);
    setMoves((m) => m + 1);

    const [a, b] = nextFlipped;
    const first = deck[a];
    const second = deck[b];
    const { mismatchMs } = DIFFICULTIES[difficulty];

    if (!first || !second) {
      setFlipped([]);
      setLocked(false);
      return;
    }

    if (first.value === second.value) {
      // let the flip animation land, then commit match
      flipTimeoutRef.current = window.setTimeout(() => {
        setMatched((prev) => {
          const n = new Set(prev);
          n.add(first.id);
          n.add(second.id);
          return n;
        });
        setFlipped([]);
        setLocked(false);
      }, 420);
    } else {
      flipTimeoutRef.current = window.setTimeout(() => {
        setFlipped([]);
        setLocked(false);
      }, mismatchMs);
    }
  };

  const gridColsClass =
    DIFFICULTIES[difficulty].cols === 4 ? "grid-cols-4" : "grid-cols-4 sm:grid-cols-6";

  const boardMaxWidthClass =
    DIFFICULTIES[difficulty].cols === 4 ? "max-w-[520px]" : "max-w-[760px]";

  const faceTextClass =
    difficulty === "hard"
      ? "text-2xl sm:text-3xl"
      : difficulty === "medium"
        ? "text-3xl"
        : "text-3xl sm:text-4xl";

  return (
    <div
      className={cn(
        "min-h-screen w-full bg-gradient-to-br p-4 sm:p-6 md:p-8 text-slate-900 dark:text-slate-100 transition-colors duration-500",
        // Make the bright theme gradients more comfortable in dark mode.
        "dark:brightness-90 dark:saturate-75",
        THEMES[theme].palette
      )}
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-6 rounded-3xl bg-white/80 dark:bg-slate-950/75 p-4 shadow-xl shadow-slate-900/10 ring-1 ring-white/60 dark:ring-slate-700/50 backdrop-blur-md sm:p-6 md:flex-row md:gap-8 md:p-8">
        <section className="flex-1 space-y-4">
          <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
            <div>
              <h1 className="text-balance text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
                Memory Match
              </h1>
              <p className="mt-1 max-w-md text-sm text-slate-600 dark:text-slate-300">
                Flip cards to find matching pairs. Bigger boards = harder games.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-start gap-2 sm:justify-end">
              <button
                onClick={() => setDarkMode((v) => !v)}
                className="inline-flex items-center justify-center rounded-full bg-slate-900/5 dark:bg-slate-800/60 px-3 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 shadow-sm shadow-slate-900/10 dark:shadow-slate-900/20 transition hover:bg-slate-900/10 dark:hover:bg-slate-800/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-slate-200 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-900"
                aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              >
                {darkMode ? "☀️ Light" : "🌙 Dark"}
              </button>
              <button
                onClick={() => setShowLeaderboard(true)}
                className="inline-flex items-center justify-center rounded-full bg-amber-500 dark:bg-amber-600 px-4 py-2 text-sm font-medium text-white shadow-sm shadow-amber-900/20 transition hover:bg-amber-600 dark:hover:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-900"
              >
                🏆 Leaderboard
              </button>
              <button
                onClick={() => resetGame()}
                className="inline-flex items-center justify-center rounded-full bg-slate-900 dark:bg-slate-800 px-4 py-2 text-sm font-medium text-white shadow-sm shadow-slate-900/20 transition hover:bg-slate-800 dark:hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-slate-200 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-900"
              >
                New game
              </button>
            </div>
          </header>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] sm:text-sm">
            <InfoChip label="Moves" value={moves.toString()} />
            <InfoChip label="Time" value={formattedTime} />
            <InfoChip label="Pairs" value={`${pairsFound}/${totalPairs}`} subtle />
            <InfoChip label="Progress" value={`${Math.round(progress)}%`} subtle />
          </div>

          <div className="space-y-3">
            <SettingRow label="Theme">
              <Segmented
                value={theme}
                options={Object.entries(THEMES).map(([id, t]) => ({ id: id as ThemeId, label: t.name }))}
                onChange={(id) => resetGame({ nextTheme: id })}
              />
            </SettingRow>

            <SettingRow label="Difficulty">
              <Segmented
                value={difficulty}
                options={Object.entries(DIFFICULTIES).map(([id, d]) => ({
                  id: id as DifficultyId,
                  label: d.name,
                }))}
                onChange={(id) => resetGame({ nextDifficulty: id })}
              />
            </SettingRow>
          </div>

          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-sky-400 transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>

          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
            {previewActive
              ? "Preview: memorize the board…"
              : matched.size === deck.length && deck.length > 0
                ? "Completed! Try a harder difficulty or beat your time." 
                : difficulty === "hard"
                  ? "Hard: more pairs and shorter mismatch reveal." 
                  : difficulty === "medium"
                    ? "Medium: larger board, no preview." 
                    : "Easy: you get a short preview at the start."}
          </p>
        </section>

        <section className="flex-1">
          <div
            className={cn(
              "relative mx-auto grid gap-2.5 sm:gap-3",
              gridColsClass,
              boardMaxWidthClass
            )}
          >
            {deck.map((card, index) => {
              const isMatched = matched.has(card.id);
              const isFlipped = previewActive || flipped.includes(index) || isMatched;

              return (
                <button
                  key={card.id + "-" + index}
                  onClick={() => handleCardClick(index)}
                  disabled={locked || previewActive || isMatched}
                  className={cn(
                    "group relative aspect-[3/4] w-full select-none rounded-2xl border bg-transparent outline-none transition-transform active:scale-[0.98] disabled:cursor-default",
                    "border-slate-200/70 dark:border-slate-700/60",
                    "focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-slate-200 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-900",
                    isMatched && "opacity-90"
                  )}
                >
                  <div
                    className={cn(
                      "relative h-full w-full rounded-2xl transition-transform duration-500 [transform-style:preserve-3d]",
                      locked && "duration-300"
                    )}
                    style={{ transform: isFlipped ? "rotateY(180deg)" : "rotateY(0deg)" }}
                  >
                    {/* Back */}
                    <div
                      className={cn(
                        "absolute inset-0 flex items-center justify-center rounded-2xl",
                        "bg-slate-950 dark:bg-slate-900 text-white",
                        "shadow-sm shadow-slate-900/25 [backface-visibility:hidden]"
                      )}
                    >
                      <span className={cn("pointer-events-none", faceTextClass)}>?</span>
                    </div>

                    {/* Front */}
                    <div
                      className={cn(
                        "absolute inset-0 flex items-center justify-center rounded-2xl",
                        "bg-white dark:bg-slate-900",
                        "text-slate-900 dark:text-slate-100",
                        "shadow-md shadow-slate-900/10 dark:shadow-black/30",
                        "[backface-visibility:hidden] [transform:rotateY(180deg)]",
                        isMatched && "ring-2 ring-emerald-400/80"
                      )}
                    >
                      <span className={cn("pointer-events-none select-none", faceTextClass)}>
                        {card.value}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Save Score Modal */}
      {showSaveScore && isGameComplete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl ring-1 ring-slate-200 dark:ring-slate-700">
            <div className="text-center mb-6">
              <div className="text-5xl mb-3">🎉</div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                Congratulations!
              </h2>
              <p className="mt-2 text-slate-600 dark:text-slate-400">
                You completed the game in <span className="font-semibold text-slate-900 dark:text-slate-100">{moves} moves</span> and <span className="font-semibold text-slate-900 dark:text-slate-100">{formattedTime}</span>
              </p>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-500">
                Difficulty: <span className="font-medium capitalize">{difficulty}</span>
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor="playerName" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Enter your name for the leaderboard
                </label>
                <input
                  id="playerName"
                  type="text"
                  value={playerName}
                  onChange={(e) => {
                    setPlayerName(e.target.value);
                    if (nameCollision) setNameCollision(null);
                  }}
                  placeholder="Your name..."
                  maxLength={20}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-3 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && playerName.trim()) {
                      saveScore();
                    }
                  }}
                  autoFocus
                />
              </div>

              {nameCollision && (
                <div className="mb-4 rounded-xl bg-amber-50 dark:bg-amber-900/20 p-3 text-sm text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                  <p className="font-bold">Name already exists!</p>
                  <p className="mt-1 text-xs opacity-90">
                    "{nameCollision.name}" is already on the {difficulty} board.
                  </p>
                  <p className="mt-2 text-xs">
                    Do you want to update the score for this person?
                  </p>
                </div>
              )}

              <div className="flex gap-3">
                <button
                  onClick={() => setShowSaveScore(false)}
                  className="flex-1 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-3 text-sm font-medium text-slate-700 dark:text-slate-300 transition hover:bg-slate-50 dark:hover:bg-slate-700"
                >
                  Skip
                </button>
                {nameCollision ? (
                   <button
                    onClick={() => finalizeSave(nameCollision.id)}
                    className="flex-1 rounded-xl bg-amber-500 px-4 py-3 text-sm font-medium text-white shadow-sm transition hover:bg-amber-600"
                  >
                    Update Score
                  </button>
                ) : (
                  <button
                    onClick={saveScore}
                    disabled={!playerName.trim()}
                    className="flex-1 rounded-xl bg-amber-500 px-4 py-3 text-sm font-medium text-white shadow-sm transition hover:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Save Score
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Leaderboard Modal */}
      {showLeaderboard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg max-h-[85vh] rounded-3xl bg-white dark:bg-slate-900 shadow-2xl ring-1 ring-slate-200 dark:ring-slate-700 flex flex-col">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <span>🏆</span> Leaderboard
                </h2>
                <button
                  onClick={() => setShowLeaderboard(false)}
                  className="rounded-full p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  aria-label="Close"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {/* Filter */}
              <div className="mt-4">
                <Segmented
                  value={leaderboardFilter}
                  options={[
                    { id: "all" as const, label: "All" },
                    { id: "easy" as const, label: "Easy" },
                    { id: "medium" as const, label: "Medium" },
                    { id: "hard" as const, label: "Hard" },
                  ]}
                  onChange={setLeaderboardFilter}
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {leaderboard.length === 0 ? (
                <div className="text-center py-12">
                  <div className="text-4xl mb-3">🎮</div>
                  <p className="text-slate-600 dark:text-slate-400">No scores yet!</p>
                  <p className="text-sm text-slate-500 dark:text-slate-500 mt-1">
                    Complete a game to add your score.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {leaderboard
                    .filter((entry) => leaderboardFilter === "all" || entry.difficulty === leaderboardFilter)
                    .map((entry, index) => {
                      const rankColors = [
                        "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-700",
                        "bg-slate-100 dark:bg-slate-700/50 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-600",
                        "bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400 border-orange-200 dark:border-orange-700",
                      ];
                      const rankColor = rankColors[index] || "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700";
                      const rankEmoji = index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : `#${index + 1}`;

                      return (
                        <div
                          key={entry.id}
                          className={cn(
                            "flex items-center gap-3 rounded-xl border p-3 transition",
                            rankColor
                          )}
                        >
                          <div className="w-10 text-center font-bold text-lg">
                            {rankEmoji}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="font-semibold truncate text-slate-900 dark:text-slate-100">
                              {entry.name}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {new Date(entry.date).toLocaleDateString()}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {entry.moves} moves
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {formatTime(entry.seconds)}
                            </p>
                          </div>
                          <div className={cn(
                            "px-2 py-1 rounded-lg text-xs font-medium capitalize",
                            entry.difficulty === "hard" 
                              ? "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400"
                              : entry.difficulty === "medium"
                                ? "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400"
                                : "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400"
                          )}>
                            {entry.difficulty}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            {leaderboard.length > 0 && (
              <div className="p-4 border-t border-slate-200 dark:border-slate-700">
                <button
                  onClick={clearLeaderboard}
                  className="w-full rounded-xl border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/20 px-4 py-2 text-sm font-medium text-red-700 dark:text-red-400 transition hover:bg-red-100 dark:hover:bg-red-900/30"
                >
                  Clear All Scores
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

type InfoChipProps = {
  label: string;
  value: string;
  subtle?: boolean;
};

function InfoChip({ label, value, subtle }: InfoChipProps) {
  return (
    <div
      className={cn(
        "flex flex-col justify-between rounded-2xl border px-3 py-2 shadow-sm",
        subtle
          ? "border-slate-200/80 dark:border-slate-700/60 bg-white/70 dark:bg-slate-900/55 text-slate-600 dark:text-slate-300"
          : "border-slate-200/80 dark:border-slate-700/60 bg-slate-900/5 dark:bg-slate-900/45 text-slate-900 dark:text-slate-100"
      )}
    >
      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </span>
      <span className="mt-0.5 text-sm font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function SettingRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </span>
      {children}
    </div>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ id: T; label: string }>;
  onChange: (id: T) => void;
}) {
  return (
    <div className="inline-flex flex-wrap rounded-full bg-slate-900/5 dark:bg-slate-800/50 p-0.5 text-xs shadow-inner shadow-white/70 dark:shadow-black/30">
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            onClick={() => onChange(opt.id)}
            className={cn(
              "relative rounded-full px-3 py-1 font-medium transition",
              active
                ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow shadow-slate-900/10"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60"
            )}
            aria-pressed={active}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
