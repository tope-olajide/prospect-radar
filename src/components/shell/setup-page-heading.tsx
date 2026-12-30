import { SetupNotice } from "./setup-notice";

export function SetupPageHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return <SetupNotice eyebrow={eyebrow} title={title} description={description} />;
}
