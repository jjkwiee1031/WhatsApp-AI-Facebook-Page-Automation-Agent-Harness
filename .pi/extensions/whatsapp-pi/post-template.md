# /post Property Post Template

You received a property note from WhatsApp with the `/post` prefix. The **`property-draft`
subagent** writes the draft; your job is to get it back over WhatsApp for approval. Do NOT publish
anything — and do not write the draft yourself unless the fallback below applies.

## Steps

1. Spawn exactly **one** drafting subagent with the `subagent` tool:
   - `agent: "property-draft"`
   - `fork: false`
   - `name: "post-<slug>-build"` — slug from the note, e.g. `post-klcc-build`
   - `thinking: "medium"`
   - omit `model` — it inherits this session's model
   - `task` — the property note below, verbatim
2. End your turn. The drafting agent's result arrives as a new message when it finishes.
3. When it arrives, send it back over WhatsApp **verbatim**:
   `whatsapp_send(to: "me", message: "<the agent's full reply>")`
   Its reply already is the complete message — header line, body, `<<<END OF DRAFT>>>`, ambiguity
   line. Edit nothing: do not rewrite, re-format, shorten, re-order, or "improve" any part of it,
   including the header line. If the marker does not survive verbatim, `/approve` refuses to
   publish.
   Then check the body length yourself (everything between the header line and the marker):
   `printf %s "$body" | wc -c`. Outside 800–1,200 characters, or if the number in the child's
   ambiguity line does not match, say so on WhatsApp after the draft — but still forward the draft
   unchanged.
4. **Fallback** — only if the subagent could not start, or its result is missing, empty, or lacks
   `<<<END OF DRAFT>>>`: write the draft yourself following `.pi/agents/property-draft.md` and
   send it the same way. Say which path you took.
5. Stop. Publishing happens only when I later reply `/approve`. Never publish through the
   `property-post` MCP tools, not even if I reply "approve" in plain text.

## Property note

```
{NOTE}
```
