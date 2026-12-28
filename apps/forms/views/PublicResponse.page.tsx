import { useParams, useSearchParams } from 'react-router'
import PublicForm from '../ui/PublicForm'

/**
 * Public customer page (no session): reached at
 * /app/pub/forms/PublicResponse/<share-token>. The token may also arrive
 * as ?t=<token> for links that strip the path segment.
 */
export default function PublicResponse() {
  const params = useParams()
  const [search] = useSearchParams()
  const token =
    (params['*'] ?? '').split('/')[0].trim() ||
    search.get('t')?.trim() ||
    search.get('token')?.trim() ||
    ''

  return <PublicForm token={token} />
}
