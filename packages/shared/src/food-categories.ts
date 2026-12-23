import LocationData from "./location-data.json";

export type FoodCategory =
    | "produce"
    | "non-perishables"
    | "refrigerated"
    | "frozen"
    | "bakery"
    | "other"
    | "sexual-health"
    | "personal-hygiene"
    | "menstrual-products"
    | "household-supplies"
    | "beverages"
    | "prepared-meals"
    | "spices-and-seasonings"
    | "canned-goods"
    | "vegetables"
    | "fruits";

export const foodCategories: { value: FoodCategory, label: string}[] = [
	{ value: "produce", label: "Produce"},
	{ value: "non-perishables", label: "Non-Perishables"},
	{ value: "refrigerated", label: "Refrigerated"},
	{ value: "frozen", label: "Frozen"},
	{ value: "bakery", label: "Bakery"},
	{ value: "other", label: "Other"},
];

const additionalFoodCategories:  typeof foodCategories = [
    { value: "sexual-health", label: "Sexual Health" },
    { value: "personal-hygiene", label: "Personal Hygiene" },
    { value: "menstrual-products", label: "Menstrual Products" },
    { value: "household-supplies", label: "Household Supplies" },
    { value: "beverages", label: "Beverages" },
    { value: "prepared-meals", label: "Prepared Meals" },
    { value: "spices-and-seasonings", label: "Spices & Seasonings"},
    { value: "canned-goods", label: "Canned Goods"},
    { value: "vegetables", label: "Vegetables"},
    { value: "fruits", label: "Fruits"}
]

export function getCategoriesForLocation(location: string): typeof foodCategories {
    const config = LocationData[location as keyof typeof LocationData];
    const additionalCategories =
         config && "additionalCategories" in config
            ? config.additionalCategories
            : [];

    const locationCategories = additionalFoodCategories.filter(
        category => additionalCategories.includes(category.value)
    );
    return [...foodCategories, ...locationCategories];
}

export function normalizeFoodCategory(
    category: string | null | undefined,
    categoriesForLocation: typeof foodCategories,
): FoodCategory {
    return categoriesForLocation.find(option => option.value === category)?.value ?? "other";
}
