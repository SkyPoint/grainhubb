export interface Guide {
  id: string;
  title: string;
  intro: string;
  /** `feature`: shown only while that optional feature is switched on (admin Settings). */
  steps: { title: string; body: string; feature?: "sampleKits" }[];
}

/** Role walkthroughs. Written to match what the app actually does today. */
export const GUIDES: Guide[] = [
  {
    id: "start",
    title: "Create an account and complete your profile",
    intro: "Everyone starts the same way, then picks a role.",
    steps: [
      {
        title: "Register",
        body: "Choose Farmer / Seller, Buyer or Transportation Company, then enter your email and a password of at least 10 characters.",
      },
      {
        title: "Complete your profile",
        body: 'Open Profile from the sidebar. Add your phone number, city and state. Buyers can add a company website and mark an organic operation. Sellers choose how they are listed: as a farmer, or as a broker / grain company / other business, and can show up publicly as a plain "Seller". Use Upload photo to add a profile picture; buyers see it next to every listing from that seller.',
      },
      {
        title: "Check notifications",
        body: "The bell and the Notifications page tell you about offers, orders, freight quotes and anything else that needs your attention.",
      },
    ],
  },
  {
    id: "sellers",
    title: "For farmers and sellers (grain and hay)",
    intro: "List what you have, show buyers what it is, and respond to offers.",
    steps: [
      {
        title: "Create a listing",
        body: "My listings > New listing. Pick the commodity (hay and straw are listed by the ton, grain by the bushel), grade, quantity, asking price, location and pickup times. Add up to 6 photos of the lot (10 MB each); the first is the cover buyers see in the marketplace, and the arrows change the order.",
      },
      {
        title: "Add specifications",
        body: "Enter test weight, moisture, protein and dockage if you know them. For hay add hay type, bale type and number of bales. Specs you enter show as Self-reported.",
      },
      {
        title: "Get your grain tested",
        feature: "sampleKits",
        body: "Sample kits > Create kit. You receive a unique sample number and a printable label with a QR code. Mail the sample in. After testing and review, the listing shows Sample tested (or Officially inspected) with the lab reference.",
      },
      {
        title: "Handle offers and orders",
        body: "Offers and Orders show what buyers want. Accepting an offer reserves the quantity for the buyer at their price while they pay.",
      },
      {
        title: "Talk to buyers",
        body: "Your email address is never shown to other members. A buyer's phone and email are shared with you only after they have bought from you.",
      },
    ],
  },
  {
    id: "buyers",
    title: "For buyers",
    intro: "Find supply, buy, then arrange freight.",
    steps: [
      {
        title: "Search the marketplace",
        body: "Filter by commodity, grade, location, price and quantity. Every listing shows how its specifications are backed: Not verified, Self-reported, Sample tested or Officially inspected.",
      },
      {
        title: "Check the seller",
        body: "Listing pages show the seller's rating and verified reviews.",
      },
      {
        title: "Buy or make an offer",
        body: "Buy at the asking price, or offer less. The quantity is reserved for you while you pay.",
      },
      {
        title: "Pay the fee, then pay the seller",
        body: "At checkout you pay only the platform fee, charged per short ton purchased (lower with a buyer subscription; your rate is on your dashboard). The seller then sends you an invoice for the grain, and you pay them directly. After the fee is paid, enter the delivery destination and load details. Eligible carriers are notified and send quotes.",
      },
      {
        title: "Choose a carrier",
        body: "Freight quotes lists every quote across your loads. Compare and choose one; the choice is final and the carrier's contact details are released to you both.",
      },
      {
        title: "Leave a review",
        body: "After a purchase you can rate the seller and the carrier. Reviews are tied to your order.",
      },
    ],
  },
  {
    id: "brokers",
    title: "For brokers and other businesses",
    intro: "You can sell without being a farmer.",
    steps: [
      {
        title: "Set your seller type",
        body: 'In Profile, set "I sell as a" to Grain broker, Grain buyer / seller or Other business. Turn on "List me publicly as a seller only" if you do not want the type shown.',
      },
      {
        title: "List and manage like any seller",
        body: "Listings, specs, offers and orders work the same way as for farmers.",
      },
    ],
  },
  {
    id: "carriers",
    title: "For trucking companies",
    intro: "Quote loads once the destination is known.",
    steps: [
      {
        title: "Get notified",
        body: "You are notified when a buyer has paid and entered a destination. You never have to quote before a sale.",
      },
      {
        title: "Read the load",
        body: "Available loads shows commodity, quantity (with approximate tons and cwt), pickup, destination and timing.",
      },
      {
        title: "Submit a quote",
        body: "Price it as a flat rate, per bushel, per ton or per hundredweight. We calculate the total for the load, and you can edit it until the buyer chooses.",
      },
      {
        title: "If you are chosen",
        body: "Awarded loads shows the buyer's and seller's contact details and addresses so you can complete the haul.",
      },
    ],
  },
  {
    id: "trust",
    title: "Verification labels, reviews and payments",
    intro: "What the badges mean and how money moves.",
    steps: [
      {
        title: "Specification labels",
        body: "Not verified: nothing entered or confirmed. Self-reported: the seller entered the numbers. Sample tested: a submitted sample was tested. Officially inspected: official inspection documents were provided.",
      },
      {
        title: "Verified buyer",
        body: "GrainHubb checks a buyer's business registration and licences. The badge shows what was checked and the date.",
      },
      {
        title: "Reviews",
        body: "Buyers can review the farmer and the carrier of a purchase. If you are the party reviewed and the review is unfair, use Dispute / report on your Profile and the team will look at it.",
      },
      {
        title: "Payments",
        body: "Listing is free for farmers. At checkout the buyer pays only the GrainHubb platform fee (per short ton), handled by our payment provider. The seller then sends the buyer an invoice for the grain and is paid directly, outside GrainHubb. Transportation is billed separately between buyer and carrier. If something goes wrong with an order, contact the GrainHubb team.",
      },
    ],
  },
];
