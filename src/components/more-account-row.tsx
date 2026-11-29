import { ShieldOff } from "lucide-react";
import { SignOutButton } from "@/components/account/sign-out-button";
import { MoreRow } from "@/components/more-row";

/**
 * The account row of the More menu. While sign-in is on it is Sign out; while
 * sign-in is off Sign out would only end a session the next visit starts
 * again, so the row says what is true and leads to who can get in.
 */
export function MoreAccountRowView({ off }: { off: boolean }) {
  if (!off) {
    return (
      <li className="m-0 flex">
        <div className="flex-1">
          <SignOutButton variant="row" />
        </div>
      </li>
    );
  }
  return (
    <MoreRow
      href="/settings/account"
      icon={ShieldOff}
      label="Sign-in is off"
      hint="Opens without a password: see who can get in"
    />
  );
}
