# Prompt 08: Terms Drafting Agent

Implement the L3 Terms Drafting Agent.

Requirements:
- Draft terms exclusively from a versioned approved synthetic clause library.
- Cite clause IDs and versions for every generated section.
- Highlight variables, unresolved placeholders, deviations, and conflicts.
- Create a redline view against prior-year terms when available.
- Block finalization when an unapproved clause, missing variable, or conflict exists.
- Require explicit underwriter sign-off.
- Preserve the draft, prompt/configuration version, selected clauses, model/version, and reviewer actions.

Add tests proving that unsupported wording cannot be introduced silently.
