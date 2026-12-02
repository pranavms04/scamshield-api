import { Link } from 'react-router-dom'
import { InfoLayout, type InfoSection } from '../components/InfoLayout'
import { useSiteInfo } from '../lib/site'
import { usePageTitle } from '../lib/usePageTitle'

/*
 * Written to match what the code actually does (checked against app/api and app/models). If you change what is
 * collected or kept, change this page in the same commit. Not legal advice: have it reviewed before launch.
 */
export default function PrivacyPage() {
  usePageTitle('Privacy policy')
  const site = useSiteInfo().data
  const contact = site?.contact_email
  const mail = contact ? <a href={`mailto:${contact}`}>{contact}</a> : <>the contact address on this page</>

  const sections: InfoSection[] = [
    {
      id: 'summary', title: 'The short version', body: (
        <ul>
          <li>We <strong>don’t save the messages you check</strong>. We keep only the result and a one-way fingerprint, so we can count checks.</li>
          <li>Your name, email and mobile number are <strong>never shown to other users</strong>. People can see that a number was reported, not who reported it.</li>
          <li>We <strong>don’t sell your data</strong>, show ads, or use tracking cookies.</li>
          <li>You can <strong>download or delete your data</strong> any time from <Link to="/app/settings">Your account</Link>.</li>
        </ul>
      ),
    },
    {
      id: 'collect', title: 'What we collect and why', body: (
        <>
          <p><strong>When you create an account:</strong> your name, email, mobile number, state and (if you add it) city, plus the date you accepted our terms.
            We use these to run your account, to contact you about it (for example a password reset), to stop fake reports, and to see which states scams are spreading in.</p>
          <p><strong>When you report a scam:</strong> the number, UPI ID or link, the kind of scam, your description and any message you paste. Our team reviews it;
            if confirmed, the number, UPI ID or link is marked as a scam for everyone who checks it.</p>
          <p><strong>When you check something:</strong> the result (risk score and verdict), the time, and a one-way fingerprint of what you checked. The text itself is not stored.</p>
          <p><strong>When you send feedback:</strong> what you write, your rating, and the page you were on. Guests can add an email if they want a reply.</p>
          <p><strong>Scam lists from outside:</strong> we also use public databases of phishing and malware links, and lists from trusted
            sources such as police advisories. These contain scam numbers, UPI IDs and links, not information about our users. If you
            believe your number or website is listed by mistake, contact us and we’ll review it.</p>
          <p><strong>Technical data:</strong> like every website, our servers see your IP address and record requests for a limited time, to keep the service working and to block abuse
            (for example too many sign-in attempts).</p>
        </>
      ),
    },
    {
      id: 'share', title: 'Who can see it', body: (
        <ul>
          <li><strong>Other users:</strong> only that a number, UPI ID or link has been reported or confirmed as a scam, and how many times. Never who reported it.</li>
          <li><strong>Our moderators:</strong> the reports you send, so they can check them.</li>
          <li><strong>Service providers</strong> who help us run the site (hosting, email delivery), only as needed to provide that service.</li>
          <li><strong>Authorities:</strong> if the law requires it, for example a valid request from the police.</li>
        </ul>
      ),
    },
    {
      id: 'keep', title: 'How long we keep it', body: (
        <>
          <p>We keep your account details until you delete your account. When you do:</p>
          <ul>
            <li>your profile, feedback, API keys and reports that are still pending or were rejected are <strong>deleted</strong>;</li>
            <li>reports our team <strong>confirmed as scams</strong> are kept <strong>without your name</strong>, because they keep warning other people about that number, UPI ID or link;</li>
            <li>the results of checks you made stay in our statistics, no longer linked to you.</li>
          </ul>
          <p>Password reset links expire after {site?.reset_link_minutes ?? 30} minutes and can be used once.</p>
        </>
      ),
    },
    {
      id: 'rights', title: 'Your rights', body: (
        <>
          <p>Under India’s Digital Personal Data Protection Act, 2023, you can:</p>
          <ul>
            <li><strong>See your data:</strong> <Link to="/app/settings">Your account → Download my data</Link> gives you everything we hold about you.</li>
            <li><strong>Correct it:</strong> change your name, mobile number, state and city in <Link to="/app/settings">Your account</Link>.</li>
            <li><strong>Delete it:</strong> <Link to="/app/settings">Your account → Delete account</Link>.</li>
            <li><strong>Withdraw consent:</strong> deleting your account withdraws it. This doesn’t affect anything done before.</li>
            <li><strong>Nominate someone</strong> to act for you if you can’t, and <strong>complain</strong> to us. If you’re not happy with our answer, you can go to the Data Protection Board of India.</li>
          </ul>
        </>
      ),
    },
    {
      id: 'security', title: 'How we protect it', body: (
        <ul>
          <li>Passwords are stored only as a slow, salted hash (Argon2). Nobody, including us, can read them.</li>
          <li>The site uses HTTPS. Your sign-in is kept in your browser only until you close the tab, and you can sign out of every device from Your account.</li>
          <li>Changing or resetting your password signs you out everywhere and we email you about it.</li>
          <li>If a breach affects you, we’ll tell you and the Data Protection Board as the law requires.</li>
        </ul>
      ),
    },
    {
      id: 'cookies', title: 'Cookies', body: (
        <p>We don’t use advertising or tracking cookies, and fonts are served from our own server. Your sign-in is kept in your browser’s session storage,
          which is cleared when you close the tab.</p>
      ),
    },
    {
      id: 'children', title: 'Children', body: (
        <p>ScamShield accounts are for people aged 18 and over. Anyone can check a message without an account.</p>
      ),
    },
    {
      id: 'contact', title: 'Contact and complaints', body: (
        <>
          <p>For any question or complaint about your data, write to {mail}{site?.grievance_officer ? <> (Grievance Officer: {site.grievance_officer})</> : null}.
            We aim to reply within 7 days.</p>
          <p>If we change this policy in a way that matters, we’ll show a notice on the site before it takes effect.</p>
        </>
      ),
    },
  ]

  return (
    <InfoLayout eyebrow="Privacy" title="Privacy policy" updated="2 December 2026" sections={sections}
      intro={<p>ScamShield helps people in India check and report scam messages, numbers, UPI IDs and links. This page explains, in plain words, what we collect, why, and what you control.</p>} />
  )
}
