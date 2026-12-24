import { CONTACT_EMAIL } from '@carza/shared';
import { LEGAL_ENTITY, LEGAL_MAILING_ADDRESS, LEGAL_PHONE } from './legal';

/** The public contact email as a mailto link. */
export function ContactEmail() {
  return (
    <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold underline underline-offset-4">
      {CONTACT_EMAIL}
    </a>
  );
}

/** Full contact block: company, email, and mailing address and phone once set. */
export function ContactBlock() {
  return (
    <address className="not-italic">
      {LEGAL_ENTITY}
      <br />
      Email: <ContactEmail />
      {LEGAL_MAILING_ADDRESS ? (
        <>
          <br />
          Mail: {LEGAL_MAILING_ADDRESS}
        </>
      ) : null}
      {LEGAL_PHONE ? (
        <>
          <br />
          Phone: {LEGAL_PHONE}
        </>
      ) : null}
    </address>
  );
}
