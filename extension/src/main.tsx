import { createRoot } from "react-dom/client";

import { App } from "./app";
import { loadState } from "./settings";

void loadState().then((state) => createRoot(document.getElementById("root") as HTMLElement).render(<App initial={state} />));
