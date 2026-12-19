/* =============================================================================
   THE DATA FOLDER CHECK: the front half of the version stamp
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife in RBLibrary 0.13.0. The back half is
   rblibrary::data_version in Rust, which decides at startup, before any
   command can run. This does two jobs, at two different moments on purpose:

     1. DECIDE, before any tool loads (checkDataFolder). A folder written by a
        newer build freezes every write for the session. It has to run first:
        a tool that has loaded saves the moment anything is touched, and by
        then the damage is done.
     2. EXPLAIN, once the window is up (showDataFolderGate). It should be the
        first startup question, ahead of any lock screen, because it answers
        "why does nothing I do stick?"

   WHY FREEZING AND NOT WARNING. Every file in a newer folder still parses. The
   fields this build doesn't know are dropped on the way in, silently, and the
   first save writes the folder back without them. A banner over a tool that
   saves anyway is a banner that watched it happen.
============================================================================= */

/** What the back end decided (rblibrary::data_version::DataFolderStatus). */
export interface DataFolderStatus {
  state: "fresh" | "ok" | "newer" | "unreadable";
  found: number | null;
  supported: number;
}

/** The app's confirmation window: a title, a message, one button that does
 *  something, and `reopen`, called however it's dismissed. `notice` asks for
 *  a single button and no Cancel. */
export type ConfirmFn = (
  opts: { title: string; message: string; confirmLabel: string; reopen?: () => void; notice?: boolean },
  onConfirm: () => void,
) => void;

export interface DataFolderCheckOptions {
  /** The app's name, as people read it. */
  appName: string;
  /** Asks the back end. Usually invoke("data_folder_status"). */
  status: () => Promise<DataFolderStatus>;
  /** Stops every save in the front end, with the sentence to show when one is
   *  refused. */
  freeze: (message: string) => void;
  /** Where to report a check that couldn't run (a dev log). */
  onError?: (err: unknown) => void;
  /** Where the stamp lives, for the unreadable message. */
  stampFile?: string;
}

let outcome: DataFolderStatus | null = null;
let checkedFor = "";

/**
 * Asks what was decided and freezes writes if this build mustn't write to the
 * folder. Call BEFORE any tool initializes. Returns what was decided, or null.
 *
 * A failure to ask is treated as "carry on": the check guards against a rare
 * mistake, and an app made unusable because the guard couldn't be reached is
 * a worse failure than the one it prevents.
 */
export async function checkDataFolder(opts: DataFolderCheckOptions): Promise<DataFolderStatus | null> {
  checkedFor = opts.appName;
  try {
    outcome = await opts.status();
  } catch (err) {
    opts.onError?.(err);
    outcome = null;
    return null;
  }
  if (outcome.state === "newer") {
    opts.freeze(
      `This data folder was written by a newer version of ${opts.appName} ` +
        `(format ${outcome.found}, this build understands ${outcome.supported}). ` +
        `Nothing will be saved, so that version's data stays intact. Close this ` +
        `and open the newer version instead.`,
    );
  } else if (outcome.state === "unreadable") {
    opts.freeze(
      "This data folder's version stamp could not be read, so which version " +
        "wrote it is unknown and nothing will be saved. Close the app, then " +
        `repair or delete ${opts.stampFile ?? "app/data-version.json"}.`,
    );
  }
  return outcome;
}

/**
 * The first startup question, shown only when the check froze the folder:
 * says what's wrong, and offers closing the app. Dismissing leaves it open and
 * read-only, which is a real answer (looking something up in a folder you
 * mustn't write to is what a read-only session is for).
 *
 * Resolves once answered, however, so the next startup question queues behind
 * it rather than opening on top of it.
 */
export async function showDataFolderGate(deps: { confirm: ConfirmFn; quit: () => void }): Promise<void> {
  if (!outcome || (outcome.state !== "newer" && outcome.state !== "unreadable")) return;
  const appName = checkedFor;

  const message =
    outcome.state === "newer"
      ? `This data folder was written by a newer version of ${appName}. It is ` +
        `in format ${outcome.found}, and this build reads format ${outcome.supported}.\n\n` +
        `Everything is still here and nothing has been changed. Saving has been ` +
        `turned off for this session, so opening the newer version again will find ` +
        `its data exactly as it left it.`
      : `The file recording which version wrote this data folder could not be read, ` +
        `so there is no way to tell whether this build should be writing to it.\n\n` +
        `Saving has been turned off for this session. Nothing has been changed.`;

  await new Promise<void>((resolve) => {
    deps.confirm(
      {
        title: "This data folder is not one this version can write to",
        message,
        confirmLabel: `Close ${appName}`,
        reopen: resolve,
      },
      () => {
        resolve();
        deps.quit();
      },
    );
  });
}

/** For tests: forget what was decided. */
export function resetDataFolderCheck(): void {
  outcome = null;
  checkedFor = "";
}
