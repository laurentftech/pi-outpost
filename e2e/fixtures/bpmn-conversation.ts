import { readFileSync } from "node:fs";
import path from "node:path";

export const BPMN_PATH = "diagrams/order.bpmn";
export const BPMN_BROKEN_PATH = "diagrams/broken.bpmn";
export const BPMN_HOSTILE_PATH = "diagrams/hostile.bpmn";
export const BPMN_GONE_PATH = "diagrams/gone.bpmn";
export const BPMN_EXAMPLE = readFileSync(path.join(import.meta.dirname, "../../skills/bpmn/example.bpmn"), "utf8");
export const BPMN_BROKEN = "<html><body>not BPMN</body></html>";
export const BPMN_HOSTILE = BPMN_EXAMPLE.replace(
  'name="Review order"',
  'name="Review &lt;img src=https://example.com/x.png onerror=window.__bpmnXss=1&gt; &lt;script&gt;window.__bpmnXss=2&lt;/script&gt;"',
);

export const BPMN_FILES = {
  [BPMN_PATH]: BPMN_EXAMPLE,
  [BPMN_BROKEN_PATH]: BPMN_BROKEN,
  [BPMN_HOSTILE_PATH]: BPMN_HOSTILE,
};

export const BPMN_REPLY_TEXT = `Here it is:\n\n![Order review](./${BPMN_PATH})\n\nAnd the one you deleted:\n\n![Gone](./${BPMN_GONE_PATH})\n`;
