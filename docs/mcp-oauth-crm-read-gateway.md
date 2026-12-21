# LEX OAuth read gateway: dark SQL increment

This migration only introduces scope persistence and a database gateway with **no execute grant** for anonymous, authenticated or service-role clients. The current OAuth pilot is unchanged. No mint, Worker adapter, consent screen, client app, connector registration or deployment is included.

## Read operations

| Operation                                  | Exact required consent         | Database visibility                                                                                                 |
| ------------------------------------------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| lex_count_leads                            | leads:read                     | Exact totals for non-archived leads in the authorized firm, assigned to the connected user, and by stage            |
| lex_search_leads, lex_get_lead             | leads:read                     | Active firm membership; non-archived leads only                                                                     |
| lex_search_contacts, lex_get_contact       | contacts:read                  | Active firm membership; non-archived contacts only; email and phone on detail only                                  |
| lex_search_cases, lex_get_case             | cases:read                     | Active firm membership and current assignment/author/admin rules in crm_can_access_case                             |
| lex_list_linked_documents for case or task | cases:read + documents:read    | Current case ACL and crm_can_read_case_document; task links must be recorded explicitly and match the case and firm |
| lex_list_linked_documents for contact      | contacts:read + documents:read | Active owner, admin or lawyer; contact and document must belong to the same firm                                    |

Documents are metadata only. File names, raw contents, storage paths, signed URLs, fiscal/bank fields, notes and narrative are outside this increment. LEX has no validated direct lead-document association here: the gateway rejects subject lead rather than guessing from the contact, draft or case. Search uses literal matching, scoped to the credential's firm. Caller-supplied firm or user IDs are not accepted. The identifier and record version can support an edit preview later; this function never mutates CRM records.

## Internal handoff

The new lease columns are scopes (text array) plus nullable crm_actions_consented_at (timestamp). Legacy rows remain [cases:read] with a null marker. The private lex_mcp.oauth_resolve_access(text,text[]) requires a new lex_crm_oauth_access_<64 hex> credential, explicit v2 consent, every requested scope, a live account/membership and a matching current role. It emits SQLSTATE LM401, LM403 or LM429, mapped to controlled responses in the read RPC. The access table contains only token hashes.

Any future mint/exchange must use a distinct lex_crm_oauth_lease_<64 hex> lease prefix, mint its own access prefix, verify/retain the exact consent scopes and marker, and use an individually authorized firm setup. **Do not pass a v2 lease to the legacy exchange or repurpose legacy tokens.** Until that integration is tested, this public-schema RPC must stay ungranted, with no routing or tools advertised. The old transport recognizes only the old token prefix and does not expose these new read projections.

supabase/tests/mcp-oauth-crm-read.sql exercises the DB ACL, defaults, token separation, scope intersections, projections and disabled route against synthetic records. Run only on a disposable DB, never a linked database.

The count lives in crm_mcp_oauth_count_leads(text). It accepts only the expanded OAuth access
token and returns firmTotal, assignedToMe, and byStage from one database query. The count follows
the lead search's non-archived filter, so closed stages still count until archived. It has no
execute grant for transport roles. Supabase test mcp-oauth-count-leads.sql covers this boundary.
