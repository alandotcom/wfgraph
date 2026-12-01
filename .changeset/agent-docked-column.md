---
"@wfgraph/client": minor
---

The build agent now sits in a column along the left edge of the editor's canvas, below the outline, with its prompt line at the column's foot and the open conversation filling the space between. The conversation no longer covers the steps on the canvas, so it stays open while the agent's edits land and while a step is open in the Inspector, and opening a workflow, Fit view and every camera placement keep the steps clear of the column. A person resizes the column by dragging its right edge or with the arrow keys on it, between 288px and 560px, and the browser keeps the width across workflows and reloads. Since the agent no longer floats over the canvas, Cmd+J (Ctrl+J), the Hide agent and Show agent controls and the palette's Hide agent command are gone, and the prompt line no longer shrinks to a one-line pill at rest. A host that turns no agent on keeps the outline floating at the canvas's top left as before. Phones are unchanged.
