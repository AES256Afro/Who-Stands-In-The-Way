// Why Medicare for All, and why a public option isn't the same: sourced figures, each with its link.
import { h, chrome, footer } from "./main.js";

const FACTS = {
	problem: [
		["26.7 million people (7.9%) had no health insurance at all in 2025.", "U.S. Census Bureau, Health Insurance Coverage in the United States: 2025, Sept 2026", "https://www.census.gov/library/publications/2026/demo/p60-291.html"],
		["46% of working-age adults had inadequate coverage in mid-2026: uninsured, a gap in coverage during the year, or insured but unable to afford care.", "Commonwealth Fund 2026 Biennial Health Insurance Survey, Oct 2026", "https://www.commonwealthfund.org/publications/surveys/2026/oct/state-health-insurance-coverage-2026-biennial-survey"],
		["The U.S. spent $5.3 trillion on health care in 2024: $15,474 per person, 18% of the economy.", "CMS, National Health Expenditure Fact Sheet, 2024 data", "https://www.cms.gov/data-research/statistics-trends-and-reports/national-health-expenditure-data/nhe-fact-sheet"],
		["That is about twice what comparable wealthy countries spend per person ($14,775 vs. an average of $7,860 in 2024, OECD-based figures).", "Peterson-KFF Health System Tracker, March 2026", "https://www.healthsystemtracker.org/chart-collection/health-spending-u-s-compare-countries/"],
		["About 23 million adults owed medical debt over $250, and about 3 million owed more than $10,000 (2019 bills, Census survey).", "KFF analysis, March 2022", "https://www.kff.org/health-costs/1-in-10-adults-owe-medical-debt-with-millions-owing-more-than-10000/"],
		["U.S. drug prices averaged 278% of prices in other high-income countries in 2022; brand-name drugs 422%.", "RAND Corporation, Feb 2024", "https://www.rand.org/pubs/research_reports/RRA788-3.html"],
		["Coverage is tied to jobs: by June 2020, up to 7.7 million workers had lost jobs that came with health insurance, affecting 14.6 million people with their families.", "Commonwealth Fund, Oct 2020", "https://www.commonwealthfund.org/publications/issue-briefs/2020/oct/how-many-lost-jobs-employer-coverage-pandemic"],
	],
	singlePayer: [
		["Administration took 34.2% of U.S. health spending in 2017 ($2,497 per person), against 17.0% ($551 per person) in Canada's single-payer system. Insurer overhead alone: $844 per person vs. $146.", "Himmelstein, Campbell, Woolhandler, Annals of Internal Medicine, Jan 2020 (the authors back single-payer)", "https://doi.org/10.7326/M19-2818"],
		["A Yale-led model of the Medicare for All Act estimated national health spending would fall 13%, more than $450 billion a year, and that more than 68,000 lives would be saved each year.", "Galvani et al., The Lancet, Feb 2020", "https://doi.org/10.1016/S0140-6736(19)33019-3"],
		["The Congressional Budget Office modeled five single-payer designs: national health spending in 2030 would range from $0.7 trillion lower to $0.3 trillion higher, with nearly universal coverage and lower out-of-pocket costs. It also warned that demand could outrun supply, causing longer waits.", "Congressional Budget Office, Dec 2020", "https://www.cbo.gov/publication/56811"],
	],
	publicOption: [
		["Nevada's public option drew 10,762 enrollees in its first year (2026), less than a third of the roughly 35,000 the state projected.", "KFF Health News, Feb 2026", "https://kffhealthnews.org/health-care-costs/nevada-public-option-health-insurance-aca-obamacare-enrollment/"],
		["Washington's public option grew to 94,000 people (30% of its marketplace) by 2025, but early on only one insurer delivered meaningfully lower premiums, and networks were narrow because many providers refused its payment cap.", "KFF Health News, Feb 2026; Georgetown Center on Health Insurance Reforms, March 2023", "https://chir.georgetown.edu/?p=7128"],
		["Colorado's public option did lower individual-market premiums by over $100, though insurers missed the state's premium-cut targets.", "Colorado Division of Insurance, Jan 2025 (citing Brown University research)", "https://doi.colorado.gov/news-releases-consumer-advisories/colorado-option-lowers-premiums-and-saves-coloradans-money"],
		["The main argument against an optional public plan is adverse selection: if insurers and employers can steer sicker people into it, its costs and premiums climb. No state data yet shows this happening; it is a risk, not a measured result.", "Public Citizen, May 2026 (advocacy)", "https://www.citizen.org/article/why-medicare-for-all-is-better-than-a-public-option-or-medicare-buy-in/"],
	],
	opinion: [
		["66% of adults favored a national health plan where everyone gets coverage from a single government plan (Sept 2026). Support dropped to about a third when people heard it could raise taxes, and to about a quarter when told it could delay care.", "KFF Health Tracking Poll, Sept 2026", "https://www.kff.org/?p=717545"],
	],
};

const list = (rows) => `<ul class="facts">${rows.map(([fact, src, link]) => `<li><p>${h(fact)}</p><a href="${h(link)}" target="_blank" rel="noopener">${h(src)} ↗</a></li>`).join("")}</ul>`;

export function renderWhy() {
	document.querySelector("#app").innerHTML = `${chrome()}<main class="wrap why">
		<h1 class="pageh">Why Medicare for All</h1>
		<p class="lede">One public plan covering everyone, paid for together, the way we pay for public schools and fire departments. Here is the case, with a source for every number.</p>
		<section class="card"><h2>What we have now</h2>${list(FACTS.problem)}</section>
		<section class="card"><h2>What single-payer would change</h2>${list(FACTS.singlePayer)}</section>
		<section class="card" id="public-option"><h2>Why a public option isn't the same</h2>
			<p>A public option adds a government plan you can choose next to private insurance. Medicare for All puts everyone in one plan. With a public option, private insurers stay in charge of most people's coverage, coverage still depends on your job and your choices, and most of the paperwork savings of a single system are lost. That is why this site doesn't count a public option as support.</p>
			<p class="note">Here is what the states that tried one have actually seen:</p>${list(FACTS.publicOption)}</section>
		<section class="card"><h2>What the public thinks</h2>${list(FACTS.opinion)}</section>
		<p class="note">Want to see who is standing in the way? <a href="#/">Find your members</a> · <a href="#/method">How we count</a></p>
	</main>${footer()}`;
}
