import { getVisitorUser } from "@/utils/visitor-auth";
import { useState } from "react";
import { saveWantMore } from "@/utils/want-more-api";
import { removeWantMore } from "@/utils/want-more-api";
import { TrendingUp } from "@mui/icons-material";

// defines the inventory statuses that a food card can display
type Availability = "in_stock" | "running_out" | "out_of_stock";

interface FoodLabelProps {
	label: string;
	availability: Availability;
	foodId: string;
	locationId: string;
	wantsMore: boolean;
	onWantMoreChange: (foodId: string, wantsMore: boolean) => void;
	requestsDisabled: boolean;
	isHighlighted: boolean;
}

// maps each availability value to accessible status text and color styling
const availabilityStyles: Record<Availability, {text: string; classes: string;}> = {
	in_stock: {
		text: "IN STOCK",
		classes: "border-green-300 bg-green-100 text-green-800",
	},
	running_out: {
		text: "RUNNING OUT",
		classes: "border-yellow-300 bg-yellow-100 text-yellow-800",
	},
	out_of_stock: {
		text: "OUT OF STOCK",
		classes: "border-red-300 bg-red-100 text-red-800",
	},
};


export default function FoodLabel({ label, availability, foodId, locationId, wantsMore, onWantMoreChange, requestsDisabled, isHighlighted}: FoodLabelProps) {
	const status = availabilityStyles[availability];
	const [isSaving, setIsSaving] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);

	// Function to add breaks for words longer than 10 characters and at the beginning of numbers
	const addBreaks = (text: string) => {
		return text
			.split(" ")
			.map((word) => {
				if (word.length > 10) {
					// First, add soft breaks before numbers
					let processedWord = word.replace(/(\d+)/g, "\u200B$1");
					// Then, insert a soft break every 10 characters
					processedWord = processedWord
						.replace(/(.{10})/g, "$1\u200B")
						.replace(/\u200B$/, "");
					return processedWord;
				}
				return word;
			})
			.join(" ");
	};

	async function handleWantMoreClick() {
		if (isSaving || requestsDisabled) {
			return;
		}

		setIsSaving(true);
		setErrorMessage(null);
		try {
			if (wantsMore) {
				await removeWantMore(locationId,foodId);
				onWantMoreChange(foodId, false);
			} else {
				await saveWantMore(locationId, foodId);
				onWantMoreChange(foodId, true);
			}
		} catch (error) {
			setErrorMessage (
				error instanceof Error
				? error.message
				: "Could not prepare your request. Please try again."

			);
		} finally {
			setIsSaving(false);
		}
	}

	return (
		<div className={`flex flex-col items-center justify-center gap-2 rounded-md p-2 py-4 text-center text-2xl font-semibold text-slugSecondaryBlue shadow-md ${isHighlighted ? "outline outline-2 outline-slugBlue" : ""}`} id={`food-${foodId}`}>
			<p className="break-words">
				{addBreaks(label)}
			</p>

			<span
				className={`rounded-full border px-3 py-1 text-xs font-bold tracking-wide ${status.classes}`}
			>
				{status.text}
			</span>

			<button
				type="button"
				onClick={handleWantMoreClick}
				aria-label={wantsMore ? `Undo request for ${label}` : `Want more ${label}`}
				aria-pressed={wantsMore}
				disabled={isSaving || requestsDisabled}
			>
				{isSaving ? "Preparing..." : wantsMore ? "Undo request" : "Want more"}
			</button>
			{errorMessage && <p role="alert">{errorMessage}</p>}
		</div>
	);
}
