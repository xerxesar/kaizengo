import Link from 'next/link'

export default function NotFound() {
  return (
    <section className="error-state">
      <h1>Page not found</h1>
      <p>The page you are looking for does not exist or has not been published yet.</p>
      <p>
        <Link href="/">Back to home</Link>
      </p>
    </section>
  )
}
