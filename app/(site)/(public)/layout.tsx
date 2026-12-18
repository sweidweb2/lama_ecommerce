import { FloatingCartButton } from "@/components/(public)/cart/FloatingCartButton";

export default function StorefrontLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <div className="relative flex flex-col">
            {/* Navbar, <main> and Footer come from the (site) layout. */}
            <div className="flex-1">{children}</div>
            <FloatingCartButton />
        </div>
    );
}
