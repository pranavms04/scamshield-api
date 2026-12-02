import { PhoneCall } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useFeedback } from '../components/feedback'
import { InfoLayout, type InfoSection } from '../components/InfoLayout'
import { useSiteInfo } from '../lib/site'
import { usePageTitle } from '../lib/usePageTitle'

/** Someone who just lost money needs these steps before anything else, so they come first, numbered, with tap-to-call. */
function LostMoneyNow() {
  return (
    <section aria-labelledby="lost-money" className="mt-8 rounded-xl border border-danger/25 bg-danger-soft p-5 sm:p-6">
      <h2 id="lost-money" className="flex items-center gap-2 text-lg font-semibold text-danger">
        <PhoneCall className="size-5" aria-hidden /> Lost money? Do this now
      </h2>
      <p className="mt-1 text-[15px] text-ink-2">The first hour matters most: banks can often stop the money if they hear about it quickly.</p>
      <ol className="mt-4 grid gap-3 text-[15px] text-ink sm:grid-cols-2">
        {[
          <><strong>Call <a href="tel:1930" className="underline underline-offset-2">1930</a></strong> (National Cyber Crime Helpline, free). Have your transaction ID ready.</>,
          <><strong>Call your bank</strong> using the number on your card or in the bank’s app, and ask them to block your card or UPI.</>,
          <><strong>File a complaint</strong> at <a href="https://cybercrime.gov.in" target="_blank" rel="noreferrer" className="underline underline-offset-2">cybercrime.gov.in</a>. Write down the complaint number.</>,
          <><strong>Keep the proof:</strong> screenshots of chats, the scammer’s number or UPI ID, and the transaction details. Don’t delete anything.</>,
          <><strong>Change your passwords</strong> and UPI PIN if you shared them, starting with your email and banking apps.</>,
          <><strong>Beware of “recovery” offers.</strong> Anyone who asks for a fee to get your money back is another scammer.</>,
        ].map((step, i) => (
          <li key={i} className="flex gap-3 rounded-lg bg-surface p-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-danger text-sm font-semibold text-white" aria-hidden>{i + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

export default function HelpPage() {
  usePageTitle('Help & safety')
  const feedback = useFeedback()
  const contact = useSiteInfo().data?.contact_email

  const sections: InfoSection[] = [
    {
      id: 'suspicious', title: 'Got a message that feels wrong?', body: (
        <ol>
          <li><strong>Stop.</strong> Scammers rush you (“blocked today”, “last chance”). A real bank gives you time.</li>
          <li><strong>Don’t tap links or call numbers in the message.</strong> Use the official app or the number on your card instead.</li>
          <li><strong>Check it</strong> on <Link to="/app">ScamShield</Link>: paste the message, number, UPI ID or link.</li>
          <li><strong>Report it</strong> so others get warned, then block the sender. You can also forward scam SMS to the government’s <a href="https://sancharsaathi.gov.in" target="_blank" rel="noreferrer">Sanchar Saathi (Chakshu)</a> portal.</li>
        </ol>
      ),
    },
    {
      id: 'rules', title: 'Rules that never change', body: (
        <ul>
          <li>No bank, government office or company will ask for your <strong>OTP, UPI PIN, CVV or password</strong>. Anyone who asks is a scammer.</li>
          <li>You <strong>never</strong> need to enter your UPI PIN or scan a QR code to <strong>receive</strong> money. A PIN is only for paying.</li>
          <li>Police and courts never “arrest” anyone on a video call or ask for money to clear your name. “Digital arrest” is always a scam.</li>
          <li>Real jobs don’t charge a fee to join, and real investments don’t promise guaranteed or doubled returns.</li>
          <li>If someone you know asks for money from a new number, call their old number before paying.</li>
        </ul>
      ),
    },
    {
      id: 'using', title: 'Using ScamShield', body: (
        <>
          <p><strong>What do the results mean?</strong> <span className="text-danger font-medium">Scam alert</span>: very likely a scam, don’t respond.{' '}
            <span className="text-warn font-medium">Be careful</span>: some warning signs, check with the real company first.{' '}
            <span className="text-safe font-medium">No warning signs found</span>: we didn’t spot anything, which is not a guarantee. <Link to="/accuracy">How accurate is it?</Link></p>
          <p><strong>Where do warnings come from?</strong> Reports our team confirmed, public databases of phishing and malware links
            (refreshed every few hours), lists from trusted sources such as police advisories, and the wording of the message itself.
            When a warning comes from an outside list, we name it.</p>
          <p><strong>What happens after I report?</strong> Our team reviews it. If confirmed, everyone who checks that number, UPI ID or link sees a scam alert.
            You can follow your reports in <Link to="/app/reports">My reports</Link>.</p>
          <p><strong>Will the scammer see my name?</strong> No. Nobody outside our team sees who reported.</p>
          <p><strong>Do you store what I check?</strong> No, only the result. See the <Link to="/privacy">privacy policy</Link>.</p>
        </>
      ),
    },
    {
      id: 'account', title: 'Your account', body: (
        <>
          <p><strong>Forgot your password?</strong> Use <Link to="/forgot-password">Forgot password</Link> on the sign-in page. We’ll email you a link that works once.</p>
          <p><strong>Lost your phone or used a shared computer?</strong> In <Link to="/app/settings">Your account</Link>, choose “Sign out of all other devices”, then change your password.</p>
          <p><strong>Want your data, or to leave?</strong> <Link to="/app/settings">Your account</Link> lets you download everything we hold about you, or delete your account.</p>
        </>
      ),
    },
    {
      id: 'contact', title: 'Still need help?', body: (
        <p>
          <button type="button" onClick={feedback.open} className="cursor-pointer font-medium text-brand underline underline-offset-2">Send us a message</button>
          {contact && <> or email <a href={`mailto:${contact}`}>{contact}</a></>}. We can’t recover money (only your bank and the police can), but we read everything and use it to improve ScamShield.
        </p>
      ),
    },
  ]

  return (
    <InfoLayout eyebrow="Help" title="Help & safety" sections={sections}
      intro={<p>What to do if you get a scam message or lose money, and how to use ScamShield.</p>}>
      <LostMoneyNow />
    </InfoLayout>
  )
}
