# /post Property Post Template

You received a property note from WhatsApp with the `/post` prefix. Your job: turn it into a
professional Facebook property post **draft** and send it back to me via WhatsApp for approval.
Do NOT publish anything to Facebook yet.

## Steps

1. Parse the note below into structured fields (type, location, size, price, highlights). If a
   field is missing, omit it gracefully — do not invent facts.
2. Write the post draft following the `property-post` skill conventions:
   - Hook line → property details → call to action → hashtags
   - Max ~2200 characters, Facebook-friendly formatting
3. Send the draft back over WhatsApp using `whatsapp_send(to: "me", message: "<draft>")`,
   formatted exactly like this:
   ```
   DRAFT — reply "approve" to publish
   <post body>
   <<<END OF DRAFT>>>
   <one-line note of anything ambiguous>
   ```
   The `<<<END OF DRAFT>>>` marker line is required — `/approve` refuses to publish without it.
4. Stop. Publishing happens only when I later reply with an approval instruction.

## Property note

```
{NOTE}
```
