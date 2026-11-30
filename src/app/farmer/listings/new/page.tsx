import type { Metadata } from "next";
import { Card } from "antd";
import { PageHeader } from "@/components/ui/PageHeader";
import { ListingForm } from "@/features/listings/components/ListingForm";
import { mediaEnabled } from "@/server/integrations/cloudinary";

export const metadata: Metadata = { title: "New listing" };

export default function NewListingPage() {
  return (
    <>
      <PageHeader title="New listing" subtitle="Describe the grain you want to sell." />
      <Card>
        <ListingForm mode="create" backHref="/farmer/listings" mediaEnabled={mediaEnabled()} />
      </Card>
    </>
  );
}
