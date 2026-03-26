const PRETTY_NAMES = [
    "Netflix Subscription",
    "KFC Order",
    "Hotstar Premium",
    "Starbucks",
    "Amazon Purchase",
    "Spotify Premium",
    "Zomato Food Delivery",
    "Swiggy Order",
    "Apple Store",
    "Nike Purchase",
    "PlayStation Bill",
    "BookMyShow",
    "Dominos Pizza",
    "Blinkit Groceries",
    "Zepto Express",
    "Uber Rides",
    "Ola Cabs",
    "Prime Video",
    "MakeMyTrip",
    "Decathlon"
];

const PRETTY_USERS = [
    "John Doe",
    "Alice Smith",
    "Michael B.",
    "Sarah Jenkins",
    "David G.",
    "Priya M.",
    "Rajesh K.",
    "Nina Patel",
    "Rahul S.",
    "Emma Carter",
    "Liam N.",
    "Oliver T."
];

export function getStoreName(id: string | null | undefined): string {
    if (!id) return "Unknown Entity";
    
    let hash = 0;
    for (let i = 0; i < id.length; i++) {
        hash = id.charCodeAt(i) + ((hash << 5) - hash);
    }
    
    if (id.toLowerCase().includes("user_") && !id.toLowerCase().includes("merchant")) {
        const index = Math.abs(hash) % PRETTY_USERS.length;
        return PRETTY_USERS[index];
    }
    
    const index = Math.abs(hash) % PRETTY_NAMES.length;
    return PRETTY_NAMES[index];
}
