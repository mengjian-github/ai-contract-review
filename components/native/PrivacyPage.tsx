import type { NativeRouteProps } from "@/components/native/registry";
import LegalPage from "./LegalPage";

/** /privacy/ — the privacy policy; the platform supplies the copy through `content`. */
export default function PrivacyPage(props: NativeRouteProps) {
  return <LegalPage {...props} />;
}
