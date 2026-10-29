import { redirect } from "next/navigation";

/** Carriers no longer quote listings: they quote paid loads (client rule). Old links land here. */
export default function TransportListingPage() {
  redirect("/transport/freight");
}
