import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { aiStatus } from '../data/actions'
import { PublicPage } from './public'

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section><h2 className="mb-2 text-2xl">{title}</h2><div className="space-y-3 text-muted">{children}</div></section>
)

export function PrivacyPage() {
  const { data: ai } = useQuery({ queryKey: ['ai-status'], queryFn: aiStatus })
  return (
    <PublicPage>
      <div className="mx-auto max-w-2xl space-y-10 pt-4">
        <h1 className="text-4xl">Where your data is kept, and what AI sees</h1>
        <Part title="Storage">
          <p>Projects are stored in a Supabase database and private file storage run by whoever operates this site. All projects share that database, and access rules inside it keep them apart. Only people a project owner has admitted can read a project through this site.</p>
          <p>The site's operator has administrator access to the database and could technically read what is in it. Do not store passwords, identity documents or anything you could not share with them. For full control, run your own copy: the code is open and the steps are in its documentation.</p>
        </Part>
        <Part title="What happens when you use AI">
          <p>Nothing is sent to AI when you save a note or file. It is sent when someone presses a button that says so, and then only: the text of that submission, plus the project's approved memory, roadmap, open tasks, titles of waiting suggestions and member names, so the AI can compare.</p>
          <p>Text in screenshots and PDFs is read inside your browser first. The picture itself is sent only if you choose “Read with AI”.</p>
          <p>{ai?.ready ? <>This site uses {ai.provider}, model {ai.model}.</> : 'AI is not set up on this site right now.'}{' '}
            {ai?.provider.includes('Cloudflare') && 'Cloudflare states that it does not train models on Workers AI content and does not keep it after answering. '}
            This app stores the resulting suggestions, not the request.</p>
        </Part>
        <Part title="Identity without accounts">
          <p>Your browser holds an anonymous identity. It proves “the same browser as before”, not who you are. Names are chosen freely and are not checked, so an owner should confirm a join request with the person.</p>
          <p>If you clear this site's data, use private browsing or lose the device, that identity is gone and nobody can restore it. Safari can also remove it after seven days in which you do not visit. Owners should create a device code (Members page), export a backup now and then, or transfer ownership.</p>
        </Part>
        <Part title="Leaving">
          <p>Owners can export everything and delete a project with its files at any time. If the hosting is shut down, a project survives only in the backups people have downloaded.</p>
        </Part>
      </div>
    </PublicPage>
  )
}
