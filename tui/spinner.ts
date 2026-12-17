import chalk from "chalk";

export interface SpinnerVerb {
    word: string;
    meaning: string;
}

export const SPINNER_VERBS: readonly SpinnerVerb[] = [
    { word: "Pondering", meaning: "Thinking deeply" },
    { word: "Noodling", meaning: "Playing around with ideas" },
    { word: "Musing", meaning: "Thinking quietly" },
    { word: "Whisking", meaning: "Moving quickly" },
    { word: "Conjuring", meaning: "Bringing something into existence" },
    { word: "Tinkering", meaning: "Making small adjustments" },
    { word: "Wandering", meaning: "Exploring around" },
    { word: "Brewing", meaning: "Preparing something" },
    { word: "Crafting", meaning: "Carefully creating" },
    { word: "Humming", meaning: "Working quietly" },
    { word: "Doodling", meaning: "Sketching or experimenting" },
    { word: "Fiddling", meaning: "Making little changes" },
    { word: "Scouting", meaning: "Looking for something" },
    { word: "Weaving", meaning: "Putting things together" },
    { word: "Mulling", meaning: "Thinking something over" },
    { word: "Sprouting", meaning: "Starting to grow" },
    { word: "Zipping", meaning: "Moving quickly" },
    { word: "Juggling", meaning: "Handling multiple things" },
    { word: "Stitching", meaning: "Joining pieces together" },
    { word: "Polishing", meaning: "Making something better" },
    { word: "Roaming", meaning: "Exploring freely" },
    { word: "Sifting", meaning: "Searching through things" },
    { word: "Shuffling", meaning: "Rearranging things" },
    { word: "Sculpting", meaning: "Shaping something" },
    { word: "Untangling", meaning: "Sorting out confusion" },
    { word: "Rummaging", meaning: "Searching through stuff" },
    { word: "Wiggling", meaning: "Moving playfully" },
    { word: "Plotting", meaning: "Planning something" },
    { word: "Finessing", meaning: "Improving small details" },
    { word: "Dreaming", meaning: "Imagining possibilities" },
];

const BRAILLE_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const FRAME_INTERVAL_MS = 80;
const VERB_ROTATION_INTERVAL_MS = 10_000;

let lastVerbIndex = -1;

export function pickSpinnerVerb(): SpinnerVerb {
    let index = Math.floor(Math.random() * SPINNER_VERBS.length);
    if (index === lastVerbIndex && SPINNER_VERBS.length > 1) {
        index = (index + 1) % SPINNER_VERBS.length;
    }
    lastVerbIndex = index;
    return SPINNER_VERBS[index]!;
}

export interface Spinner {
    /** Temporarily clear the spinner line so other output can be printed. */
    clear(): void;
    /** Stop animating and erase the spinner line. */
    stop(): void;
}

const NOOP_SPINNER: Spinner = {
    clear() {},
    stop() {},
};

/**
 * Show an animated Braille spinner with a random verb while a backend task runs.
 * Only animates in a TTY; in non-interactive output it stays silent.
 */
export function startSpinner(verb: SpinnerVerb = pickSpinnerVerb()): Spinner {
    if (!process.stdout.isTTY) return NOOP_SPINNER;

    let currentVerb = verb;
    let frameIndex = 0;
    let active = true;
    let lineVisible = false;

    const render = () => {
        if (!active) return;

        const frame = BRAILLE_FRAMES[frameIndex % BRAILLE_FRAMES.length]!;
        frameIndex++;

        const columns = Math.max(20, (process.stdout.columns || 80) - 1);
        const prefix = `${frame} ${currentVerb.word}`;
        const suffix = ` (${currentVerb.meaning})`;

        let styled: string;
        if (prefix.length + suffix.length <= columns) {
            styled = `${chalk.cyan(frame)} ${chalk.bold(currentVerb.word)}${chalk.dim(suffix)}`;
        } else {
            const available = Math.max(0, columns - prefix.length - 1);
            const truncated = available > 0 ? `${suffix.slice(0, available)}…` : "";
            styled = `${chalk.cyan(frame)} ${chalk.bold(currentVerb.word)}${chalk.dim(truncated)}`;
        }

        if (lineVisible) {
            process.stdout.write(`\r\x1b[2K${styled}`);
        } else {
            process.stdout.write(styled);
            lineVisible = true;
        }
    };

    const clearLine = () => {
        if (lineVisible) {
            process.stdout.write("\r\x1b[2K");
            lineVisible = false;
        }
    };

    const timer = setInterval(render, FRAME_INTERVAL_MS);
    const verbTimer = setInterval(() => {
        if (!active) return;
        currentVerb = pickSpinnerVerb();
        render();
    }, VERB_ROTATION_INTERVAL_MS);
    render();

    return {
        clear: clearLine,
        stop() {
            if (!active) return;
            active = false;
            clearInterval(timer);
            clearInterval(verbTimer);
            clearLine();
        },
    };
}
