import { Link } from 'react-router-dom'
import { InfoLayout, type InfoSection } from '../components/InfoLayout'
import { useSiteInfo } from '../lib/site'
import { usePageTitle } from '../lib/usePageTitle'

/* Plain-language terms. Not legal advice: have them reviewed before launch. */
export default function TermsPage() {
  usePageTitle('Terms of use')
  const contact = useSiteInfo().data?.contact_email

  const sections: InfoSection[] = [
    {
      id: 'what', title: 'What ScamShield is', body: (
        <>
          <p>ScamShield is a free tool that looks for warning signs in messages, phone numbers, UPI IDs and links, and lets people report scams so others are warned.</p>
          <p>It is an independent project. It is <strong>not</strong> run by, or connected to, any bank, the RBI, NPCI, the police or the Government of India.</p>
        </>
      ),
    },
    {
      id: 'advice', title: 'Our results are a guide, not a guarantee', body: (
        <>
          <p>No checker catches every scam. “No warning signs found” does <strong>not</strong> mean a message is safe, and a warning can sometimes be wrong.
            See <Link to="/accuracy">how accurate it is</Link>.</p>
          <p>Never share an OTP, PIN or password, and never pay to “receive” money, whatever our result says. If you’ve lost money, call <a href="tel:1930">1930</a> or
            go to <a href="https://cybercrime.gov.in" target="_blank" rel="noreferrer">cybercrime.gov.in</a> straight away.</p>
        </>
      ),
    },
    {
      id: 'account', title: 'Your account', body: (
        <ul>
          <li>You must be 18 or older and give true details.</li>
          <li>Keep your password to yourself. You’re responsible for what happens under your account.</li>
          <li>You can delete your account any time from <Link to="/app/settings">Your account</Link>.</li>
        </ul>
      ),
    },
    {
      id: 'reports', title: 'Reporting scams fairly', body: (
        <>
          <p>Reports warn thousands of people, so they must be honest. You agree to:</p>
          <ul>
            <li>report only numbers, UPI IDs and links that really tried to cheat you or someone you know;</li>
            <li>never report someone to settle a personal dispute, harass them or hurt a business;</li>
            <li>not include other people’s private details (beyond the scam number, UPI ID or link itself) in your description.</li>
          </ul>
          <p>Our team reviews reports and may reject or remove any of them. We may block accounts that send false or abusive reports.</p>
          <p>By sending a report, you let us use its contents to warn others and to improve the checker.</p>
        </>
      ),
    },
    {
      id: 'use', title: 'Using the service', body: (
        <ul>
          <li>Don’t try to break, overload or get around the security of the site, or collect data from it with bots beyond normal use.</li>
          <li>Developer API keys are for checking messages in your own app. Keep them secret; we may limit or revoke keys that are misused.</li>
          <li>We may change, pause or stop features, ideally with notice.</li>
        </ul>
      ),
    },
    {
      id: 'liability', title: 'Responsibility', body: (
        <>
          <p>We work hard to keep ScamShield accurate and available, but we provide it “as is”. As far as the law allows, we aren’t responsible for losses that come
            from relying on a result, from a scam we didn’t catch, or from the site being unavailable.</p>
          <p>If someone believes a report about their number is wrong, they can contact us and we’ll review it.</p>
        </>
      ),
    },
    {
      id: 'changes', title: 'Changes and contact', body: (
        <>
          <p>If we change these terms in a way that matters, we’ll show a notice on the site before the change applies. These terms are governed by the laws of India.</p>
          <p>Questions? {contact ? <>Write to <a href={`mailto:${contact}`}>{contact}</a>.</> : <>Use “Send feedback” on any page.</>} How we handle your data is explained in
            the <Link to="/privacy">privacy policy</Link>.</p>
        </>
      ),
    },
  ]

  return (
    <InfoLayout eyebrow="Terms" title="Terms of use" updated="2 December 2026" sections={sections}
      intro={<p>The rules for using ScamShield, in plain words. By creating an account you agree to them.</p>} />
  )
}
