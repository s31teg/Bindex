import { redirect } from "next/navigation";

/** The app's home is the inventory. */
export default function Home() {
  redirect("/inventory");
}
