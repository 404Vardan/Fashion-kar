import type { Metadata } from "next";
import { LegalPage } from "@/components/landing/LegalPage";

export const metadata: Metadata = {
  title: "Privacy Policy · Fashion Twin",
  description: "What Fashion Twin collects, why, who processes it, and how to delete it.",
};

// Placeholders in [brackets] must be replaced with the seller's real details before launch.
const Ph = ({ children }: { children: React.ReactNode }) => <span className="ft-ph">[{children}]</span>;

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="27 December 2026">
      <p>
        Fashion Twin is run by <Ph>Company name</Ph>, <Ph>Registered address</Ph> (&ldquo;we&rdquo;). This
        policy explains what we collect when you use the Fashion Twin website and app, why, who helps us
        process it, and how you can see or delete it. Questions go to <Ph>Contact email</Ph>.
      </p>

      <h2>The short version</h2>
      <ul>
        <li>Your closet photos and screenshots are private to your account. Nobody else can see them.</li>
        <li>Try-on photos of you are used for that one render and are never saved by us.</li>
        <li>We do not sell your data or use it for advertising.</li>
        <li>You can delete your photos, your style profile or your whole account from your profile at any time.</li>
      </ul>

      <h2>What we collect</h2>
      <ul>
        <li><strong>Account details:</strong> your email address and, if you sign in with Google, your name and profile picture from Google.</li>
        <li><strong>Closet photos</strong> you upload, the cut-outs we make from them, and the details we detect (garment type, colours, pattern, fabric, occasion). You can edit any of these.</li>
        <li><strong>Inspiration screenshots</strong> you upload to recreate a look, and the pieces we detect in them.</li>
        <li><strong>Outfits and stylist requests:</strong> outfits you save and the questions you ask the stylist.</li>
        <li><strong>Try-on photos:</strong> a photo of you, sent only when you tick the consent box. It goes to our AI provider for that render and is not written to our storage, database or logs.</li>
        <li><strong>Usage and cost records:</strong> which features you used and when, so we can apply daily limits and keep the service running. These hold no photos.</li>
        <li><strong>Preferences:</strong> your consent choices and settings.</li>
        <li><strong>Email preferences and a send log:</strong> which optional emails you want, and a note of which emails we sent you and when (not their content), so you never get the same one twice.</li>
        <li><strong>Pro subscription:</strong> if you buy Pro, your plan status, renewal dates and Razorpay&rsquo;s subscription ID. Your card, UPI and bank details go straight to Razorpay; we never see or store them.</li>
        <li><strong>Anonymous usage counts:</strong> events such as &ldquo;an outfit was saved&rdquo; or &ldquo;a try-on finished in 9 seconds&rdquo;, with your account&rsquo;s internal ID, your device type and the page path. Never photos, prompts, names, emails or anything you type. No cookies are used for this: a random ID is kept only while the tab is open. It is off if your browser sends Do Not Track or Global Privacy Control, or if you turn it off in Profile.</li>
      </ul>

      <h2>Why we use it</h2>
      <ul>
        <li>To run the features you ask for: building your digital closet, matching screenshots against it, scoring outfits, stylist suggestions and try-on.</li>
        <li>To keep accounts secure, apply fair-use limits and fix problems.</li>
        <li>We use your data on the basis of your consent, which you can withdraw at any time by deleting the data or your account.</li>
      </ul>

      <h2>Who processes it for us</h2>
      <ul>
        <li><strong>Google (Gemini API):</strong> analyses garment photos and screenshots, writes outfit explanations and generates try-on images. We use a paid Google Cloud project, under which Google does not use the content to train its models.</li>
        <li><strong>Supabase:</strong> sign-in, database and private photo storage, protected so each account can read only its own rows and files.</li>
        <li><strong>Vercel:</strong> hosts the website and API.</li>
        <li><strong>Google Cloud Run:</strong> runs background analysis jobs.</li>
        <li><strong>Resend:</strong> sends our emails (welcome, Pro and billing messages, and the optional closet-ready and weekly outfit emails) to your email address. Optional emails can be turned off in Profile or with the link in each one.</li>
        <li><strong>Razorpay:</strong> takes Pro payments (UPI Autopay and cards) and handles the recurring payment mandate. Razorpay keeps payment records as Indian law requires.</li>
        <li><strong>PostHog:</strong> receives the anonymous usage counts described above, so we can see which features work and where people get stuck.</li>
      </ul>
      <p>These providers process data only to deliver the service to us. Some of them process data outside India.</p>

      <h2>How long we keep it</h2>
      <p>
        We keep your closet, screenshots and outfits until you delete them or your account. Try-on photos
        are not kept at all. When you delete data from your profile, it is removed from our database and
        storage straight away; copies in encrypted backups expire within <Ph>30</Ph> days.
      </p>

      <h2>Your choices and rights</h2>
      <ul>
        <li><strong>See and correct:</strong> everything we detected about a garment is editable in your wardrobe.</li>
        <li><strong>Usage counts:</strong> switch &ldquo;Share anonymous usage&rdquo; off in Profile at any time.</li>
        <li><strong>Delete:</strong> from Profile you can delete your photos, your style profile, or your entire account.</li>
        <li><strong>Withdraw consent</strong> at any time, and ask us questions or raise a grievance at <Ph>Contact email</Ph>. Under India&rsquo;s Digital Personal Data Protection Act, 2023 you may also contact the Data Protection Board of India.</li>
      </ul>

      <h2>Age</h2>
      <p>Fashion Twin is for adults aged 18 and over. We do not knowingly collect data from children.</p>

      <h2>Security</h2>
      <p>
        Data is encrypted in transit. Photos sit in private storage and are shown to you through short-lived
        signed links. Access is limited per account by row-level security.
      </p>

      <h2>Changes</h2>
      <p>If we change this policy in a way that matters, we will tell you in the app before it applies.</p>

      <h2>Contact</h2>
      <p>
        <Ph>Company name</Ph>, <Ph>Registered address</Ph>. Grievance officer: <Ph>Name</Ph>, <Ph>Contact email</Ph>.
      </p>
    </LegalPage>
  );
}
