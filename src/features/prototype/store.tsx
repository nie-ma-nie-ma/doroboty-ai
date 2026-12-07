import { usePostHog } from "@posthog/react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { currentPerson, initialState, transition, type Action, type State } from "./model";
import { posthogLogger } from "../../lib/posthog-logger";
import { parseState, readState, saveState, type StoragePort } from "./storage";
function browserStorage(): StoragePort | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
function useStore() {
  const posthog = usePostHog();
  const [loaded] = useState(() => readState(browserStorage()));
  const [state, setState] = useState(loaded.state);
  const [issue, setIssue] = useState(loaded.issue);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState(loaded.blocked);
  const latest = useRef(state);
  const identifiedPersonId = useRef<string | null>(null);
  function commit(next: State, replace = false) {
    latest.current = next;
    setState(next);
    setError("");
    if (blocked && !replace) return;
    try {
      saveState(browserStorage(), next);
      setIssue("");
      if (replace) setBlocked(false);
    } catch (e) {
      setIssue((e as Error).message);
    }
  }
  function run(action: Action) {
    try {
      const previous = latest.current;
      const next = transition(previous, action);
      commit(next);

      if (action.type === "profile") {
        posthog?.capture("profile_saved");
      } else if (action.type === "toggle_saved") {
        const wasSaved = previous.saved.some(
          (item) => item.candidateId === previous.activePersonId && item.jobId === action.jobId,
        );
        const job = next.jobs.find((item) => item.id === action.jobId);
        posthog?.capture(wasSaved ? "job_unsaved" : "job_saved", {
          job_category: job?.category,
        });
      } else if (action.type === "draft") {
        posthog?.capture("application_draft_saved");
      } else if (action.type === "submit") {
        const job = next.jobs.find((item) => item.id === action.jobId);
        posthog?.capture("application_submitted", {
          job_category: job?.category,
          work_mode: job?.remoteStatus,
        });
      } else if (action.type === "stage") {
        const application = previous.applications.find((item) => item.id === action.applicationId);
        posthog?.capture("application_stage_changed", {
          from_stage: application?.stage,
          to_stage: action.stage,
        });
      } else if (action.type === "withdraw") {
        posthog?.capture("application_withdrawn");
      } else if (action.type === "publish") {
        const isNewJob = !previous.jobs.some((item) => item.id === action.job.id);
        posthog?.capture("job_published", {
          is_new_job: isNewJob,
          job_category: action.job.category,
          work_mode: action.job.remoteStatus,
        });
      } else if (action.type === "company") {
        posthog?.capture("company_profile_saved");
      }

      posthogLogger.info(posthog, "prototype workflow action completed", {
        action_type: action.type,
      });

      return true;
    } catch (e) {
      setError(
        e instanceof Error && e.name !== "ZodError"
          ? e.message
          : "Sprawdź poprawność i długość wprowadzonych danych.",
      );
      return false;
    }
  }
  function importState(raw: string) {
    try {
      const next = parseState(raw);
      commit(next, true);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }
  useEffect(() => {
    document.documentElement.classList.remove("dark");
  }, []);
  useEffect(() => {
    const person = currentPerson(state);

    if (!person) {
      if (identifiedPersonId.current) {
        posthog?.reset();
        identifiedPersonId.current = null;
      }
      return;
    }

    if (identifiedPersonId.current === person.id) return;

    // Reset before identifying when the demo switches directly between people.
    if (identifiedPersonId.current) posthog?.reset();
    // The persisted person record ID is the stable distinct ID; name is a person property only.
    posthog?.identify(person.id, { name: person.name, role: person.role });
    identifiedPersonId.current = person.id;
  }, [posthog, state]);
  return {
    state,
    issue,
    error,
    blocked,
    original: loaded.original,
    run,
    importState,
    clearError: () => setError(""),
    reset: () => commit(initialState(), true),
  };
}
type Store = ReturnType<typeof useStore>;
const Context = createContext<Store | null>(null);
export function PrototypeProvider({ children }: { children: ReactNode }) {
  const store = useStore();
  return <Context.Provider value={store}>{children}</Context.Provider>;
}
export function usePrototype() {
  const store = useContext(Context);
  if (!store) throw new Error("PrototypeProvider is required");
  return store;
}
