> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Prospect Radar
## Product Requirements, Competitive Analysis, Technical Architecture & Hack-mas Submission Plan

**Document type:** Product specification and implementation handoff  
**Version:** 1.0  
**Target event:** Fly.io Hack-mas, 26 December 2026 – 1 January 2027  
**Primary partner prize target:** Box  
**Product category:** Personal opportunity discovery and acquisition agent

---

# 1. Product definition

## 1.1 What Prospect Radar is

**Prospect Radar is a personal AI opportunity-acquisition agent that helps people turn their skills, experience, expertise and services into real work and professional opportunities.**

A user tells Prospect Radar what they can do, what they have done, what they can prove, and what they want next. The agent uses that information to discover relevant opportunities, investigate the organizations or people behind them, explain why each opportunity is worth pursuing, prepare the right application or pitch, and keep the pursuit organized until an outcome is known.

It is not limited to job searching.

A software engineer can use it to find remote employment, consulting engagements and contract projects at the same time. A graphic designer can use it to find businesses that may need branding work. A photographer can use it to identify organizations and event operators that regularly need photography. A tutor can use it to locate schools, parents' groups and learning programmes that may need their services. A consultant can use it to identify companies showing a relevant business need and prepare a specific offer.

The same agent serves these different users because the underlying process is shared:

1. Understand what the person can offer.
2. Build a reliable record of their experience and proof.
3. Discover opportunities where that offer may be valuable.
4. Qualify and prioritize those opportunities.
5. Prepare a relevant application, proposal or introduction.
6. Help the person pursue the opportunity.
7. Track what happened and learn from the outcome.

Prospect Radar is **the opportunity layer between a person's capabilities and the people or organizations that may need them**.

## 1.2 Product promise

> Tell Prospect Radar what you can do and what you want to achieve. It will keep looking for relevant opportunities, show you why they fit, prepare the right material, and help you move each one towards a real outcome.

The product should not promise that every opportunity will convert into a job, client or contract. It should promise a more consistent, evidence-based process for finding and pursuing opportunities.

## 1.3 The product's defining idea

Prospect Radar is built around one important idea:

**A person's professional identity is broader than a CV, and an opportunity is broader than a job vacancy.**

A person's professional profile may include:

- Employment history and measurable achievements.
- Technical and non-technical skills.
- Services they sell or are willing to provide.
- Industries and types of customers they understand.
- Portfolio projects, case studies and work samples.
- Certifications, licences and qualifications.
- Testimonials, references and previous clients.
- Preferred work arrangements, rates, budgets and availability.
- Career, income and professional goals.

Opportunities may include:

- Full-time and part-time employment.
- Remote and local jobs.
- Freelance contracts and paid projects.
- Businesses that may need a particular service.
- Requests for proposals, tenders and commissions.
- Consulting engagements.
- Speaking, teaching and training opportunities.
- Partnerships, collaborations and referrals.
- Fellowships, grants and professional programmes where relevant.

Prospect Radar maintains one core profile but allows several opportunity tracks to run at once. It does not force a user to choose between being a job seeker and being a service provider.

---

# 2. Problem definition

## 2.1 The central problem

People with useful skills and services often struggle to turn those capabilities into opportunities. This is not always because they lack ability or experience. It is frequently because opportunity discovery and acquisition are fragmented, repetitive and time-consuming.

A person may need to search several job boards, monitor different freelance marketplaces, inspect company websites, identify decision-makers, prepare different versions of their CV or portfolio, write proposals, remember who they contacted, and follow up at the right time.

These activities are usually managed across browser bookmarks, spreadsheets, email drafts, messaging apps, cloud folders and memory. Important details are easily lost. People spend substantial time searching and organizing, leaving less time to do the work they are qualified to do.

The problem is not simply “people cannot find jobs.” It is:

**People do not have a dependable personal system that continuously connects what they can offer to relevant opportunities and helps them pursue those opportunities well.**

## 2.2 Real-world scenario: the software engineer looking for more than a job

Consider a software engineer with several years of experience building web applications. They are open to a remote role, but they can also take on short-term contracts and provide development services to businesses.

Their week may look like this:

- They search several job boards for React, Node.js and full-stack roles.
- They open dozens of vacancies and manually compare requirements with their experience.
- They discover a role that fits, but the CV they have ready emphasizes a different type of work.
- They spend another hour editing the CV and writing a cover letter.
- They find a promising SaaS company but do not know whether it has a hiring manager, a technical lead or a public contact channel worth approaching.
- They see a freelance project that suits their skills, but the proposal requires a scope, delivery plan and estimate.
- They save some links in bookmarks and others in a spreadsheet.
- A week later, they cannot remember which recruiter they contacted or when they should follow up.

The engineer is not short of skills. Their opportunity-acquisition process is fragmented.

**How Prospect Radar solves it:**

The engineer creates one profile that captures their capabilities, project history, preferred roles, service offerings, rate expectations and work preferences. They activate a Career track, a Client Acquisition track and a Project Discovery track simultaneously.

Prospect Radar searches public sources for suitable vacancies, companies with relevant potential needs and project opportunities. It compares each opportunity with the engineer's actual evidence, explains the match, and recommends the most relevant project or work sample from the person's Box library. It prepares role-specific application materials and tailored client proposals, saves those materials to Box, and tracks every opportunity in a dedicated pipeline.

The engineer can pursue more than one type of work without maintaining three disconnected systems.

## 2.3 Real-world scenario: the graphic designer who needs clients

Consider an independent graphic designer who offers brand identity, logo design and social media design.

They have a portfolio, past client work and testimonials, but no consistent outbound sales process.

Their current process may be:

- Post finished work on social media and hope a potential customer sees it.
- Search for businesses that might need a rebrand.
- Find a business website, but have no documented reason to believe it needs the designer's services.
- Search for a business contact and try to determine the appropriate person to approach.
- Write a generic message that does not explain why the designer contacted that business.
- Forget to follow up when the first message receives no response.
- Lose track of which sample was sent to which prospect.

**How Prospect Radar solves it:**

The designer defines an ideal client profile, such as growing restaurants, beauty businesses or local service companies that need brand identity and social media assets. The agent searches for relevant public business signals, such as a company announcing a new location, launching a product, recruiting for a marketing role, or publishing material that indicates a possible branding or marketing need.

The agent must distinguish a verified signal from an assumption. It does not tell the designer that a business “needs a logo” without evidence. It shows what it found, when it found it, and why that information could make the business worth researching.

For a qualified prospect, Prospect Radar creates a short company brief, selects relevant portfolio examples from Box, drafts a personalized introduction and records the next action. The designer reviews and sends the message through their chosen channel. The agent tracks the outcome and prepares a follow-up reminder.

## 2.4 Real-world scenario: the photographer looking for bookings

A photographer may be excellent at their craft but may not have a dedicated sales team. They need to identify organizations, venues, event planners, schools, brands and agencies that may commission photography.

A general job board is not enough. The photographer needs to discover potential buyers and recurring booking opportunities.

Prospect Radar can maintain a photography-service profile, search for public event and business signals, identify organizations whose activities plausibly require photography, gather evidence and contact paths, and prepare a tailored booking pitch using relevant portfolio work and testimonials.

The system must clearly label an organization as a **potential prospect**, not as a confirmed buyer, unless there is a published request or other direct evidence.

## 2.5 Real-world scenario: the consultant looking for engagements

A business consultant may have experience solving operational problems for small and medium-sized companies. They do not necessarily want a permanent job. They want paid consulting engagements.

Their difficulty is identifying which organizations may have a problem that matches their expertise, finding a credible reason to approach them, and explaining the value of a proposed engagement.

Prospect Radar can use the consultant's service profile and evidence library to research target industries, identify publicly documented business changes or needs, qualify possible prospects, prepare a discovery-call brief and draft a focused proposal.

It should not diagnose an organization based on speculation. Every proposed angle must be grounded in public evidence or clearly marked as a hypothesis to validate in a discovery conversation.

## 2.6 Real-world scenario: the skilled tradesperson

A plumber, electrician, maintenance technician or other skilled tradesperson may not describe themselves as a “freelancer,” but they still need a steady supply of work.

They may depend on referrals, property managers, facility managers and local contractors. They need to identify organizations with relevant maintenance operations, discover published requests or supplier opportunities, and present credible evidence of their qualifications and past work.

Prospect Radar should support this kind of user through service categories, geographic preferences, qualifications, availability, service areas, work samples, references and project-based opportunity tracking.

## 2.7 Why existing workflows fail users

The problems commonly fall into seven areas:

1. **Fragmented discovery:** opportunities are spread across platforms, search engines, company websites, communities and referrals.
2. **Poor prioritization:** users see many listings but cannot quickly determine which ones are genuinely relevant or worth the effort.
3. **Repeated preparation:** CVs, proposals, portfolios and outreach messages are recreated for each opportunity.
4. **Weak evidence selection:** users do not always know which project, credential, testimonial or work sample best demonstrates their fit.
5. **Generic outreach:** messages are often not tied to a real reason for contacting a person or company.
6. **Lost follow-ups:** there is no reliable record of the last interaction, deadline or next action.
7. **No feedback loop:** users rarely have a consolidated view of which opportunities, channels and approaches are producing responses or paid work.

Prospect Radar is designed to address the full workflow, not only one of these problems.

---

# 3. Who Prospect Radar is for

## 3.1 Primary users

### A. Professionals seeking employment
People looking for full-time, part-time, remote, hybrid or local employment. This includes software developers, designers, marketers, analysts, operations professionals, administrators, product managers and other professional roles.

### B. Freelancers and independent professionals
People selling services directly to customers or businesses. This includes developers, designers, writers, editors, photographers, videographers, translators, consultants, virtual assistants and many others.

### C. Consultants, specialists and agencies
People or small teams selling expertise, project delivery or specialized services to organizations.

### D. Skilled tradespeople and local service providers
People whose work is often acquired through local businesses, property managers, contractors, institutions and referrals.

### E. Project-based professionals
People pursuing contracts, commissions, RFPs, tenders, paid collaborations and other defined pieces of work.

### F. Hybrid professionals
People pursuing several goals at once: for example, a permanent role while continuing to acquire freelance clients, or consulting engagements alongside speaking and training opportunities.

## 3.2 Secondary users

- Recent graduates building their first professional opportunity pipeline.
- Professionals changing industries or roles.
- People returning to work after a career break.
- Creators looking for commissions, brand collaborations or paid partnerships.
- Educators and trainers seeking institutions, programmes or learners.
- Small studios that want a lightweight personal prospecting and opportunity-management system.

## 3.3 Who it is not primarily for

- Large enterprise sales teams that need a full enterprise sales engagement platform.
- Employers looking to recruit candidates.
- A marketplace that hosts and guarantees payments for both buyers and sellers.
- A bulk email platform.
- A fully autonomous system that applies to every job or messages every business without user review.

Prospect Radar helps the individual find and pursue opportunities. It does not need to replace the marketplace, employer system or contract platform where the final transaction occurs.

---

# 4. Competitive research: how existing platforms work

The following analysis is based primarily on the platforms' published product pages and help documentation. Product claims and feature descriptions are treated as the companies' own descriptions, not as independently verified performance claims.

## 4.1 Job-search platforms

### Simplify

Simplify combines job discovery, personal profile data, resume tailoring, application assistance and tracking.

Its published workflow includes:

- Search jobs by role, location or company.
- Use profile information to receive role recommendations.
- Compare a job with a saved profile or resume.
- Tailor resume content to a specific job.
- Generate cover letters and application answers.
- Use Copilot to fill supported application forms while the user reviews and submits.
- Use Autopilot to submit selected supported applications.
- Keep an application history containing the materials and answers submitted.
- Find people at target companies through networking features.

Simplify distinguishes between assisted autofill and automated submission. That is an important product lesson: automation should have explicit levels of user control. Its product documentation also emphasizes checking that the saved profile, experience, work authorization and default resume are accurate before generating application materials.

**What Prospect Radar should learn:**

- A reusable profile saves users from repeatedly entering the same information.
- Application preparation should be job-specific, not a generic resume rewrite.
- Preserve the exact version of the CV, letter and answers used for each application.
- Give users clear control over whether the agent prepares an application or submits it.
- Treat a match as a recommendation, not proof that the candidate meets every requirement.

**Where Prospect Radar goes further:** it uses the same profile and evidence library for job opportunities, service prospects, paid projects and other professional opportunities.

Sources:
- https://simplify.jobs/
- https://simplify.jobs/copilot
- https://help.simplify.jobs/en/articles/8197013-the-complete-guide-to-simplify

### Teal

Teal is a career platform that combines job tracking, resume tools and career insights.

Its documented workflow includes:

- Save jobs from external job boards using a browser extension.
- Organize opportunities in a job-search tracker.
- Extract keywords and skills from job descriptions.
- Compare a resume with a job and tailor it.
- Track application stages, notes, salary information and contacts.
- Use checklists and email templates to guide next steps.
- Save contacts such as recruiters, hiring managers, colleagues and referral connections.
- Monitor the job search as a pipeline rather than a collection of browser bookmarks.

The important design pattern is that Teal does not depend only on a user searching inside Teal. Its browser extension lets the user save relevant jobs encountered elsewhere.

**What Prospect Radar should learn:**

- Users need a central record even when the opportunity is discovered outside the product.
- The opportunity record should include the original source, notes, contacts, salary or budget, status and next action.
- Keyword and skills analysis should inform a tailored application.
- Follow-up reminders and checklists should be connected to the stage of the opportunity.

**Where Prospect Radar goes further:** Prospect Radar should discover opportunities proactively and use evidence from the user's Box workspace to prepare the appropriate response. A browser extension or share-to-Radar capture flow can be added as an input route, but should not be the only route.

Sources:
- https://www.tealhq.com/tools/job-tracker
- https://www.tealhq.com/how-it-works

### Huntr

Huntr focuses on job-search organization and application management.

Its published job tracker includes:

- A Kanban-style application board.
- Activity timelines from initial application through offer.
- Contact tracking for recruiters, hiring managers and other network contacts.
- Document management for resumes, cover letters and related files.
- Job-specific notes and details.

**What Prospect Radar should learn:**

- An opportunity needs a history, not only a status field.
- Contacts must be associated with the relevant opportunity or company.
- The user should be able to see how an opportunity moved from discovery to outcome.
- Documents and communications should be tied to the opportunity that generated them.

**Where Prospect Radar goes further:** its pipelines must accommodate different acquisition workflows. A job application, a business prospect and an RFP do not move through identical stages.

Source:
- https://huntr.co/product/job-tracker

## 4.2 B2B prospecting and sales platforms

### Apollo

Apollo is a sales-intelligence and prospecting platform. Its published product positioning focuses on finding companies and contacts using a large B2B data set, filters, personas, buying-intent signals and saved-search alerts.

Its documented workflow includes:

- Define the type of company and contact to target.
- Filter prospects using attributes and personas.
- Use buying-intent topics to prioritize accounts showing interest in relevant subjects.
- Save searches and receive alerts when new records match.
- Use sequences to combine scheduled email steps with manual tasks such as calls and social-network activity.
- Personalize outreach and manage leads through a sales pipeline.

Apollo is designed primarily around sales teams and structured B2B data. Prospect Radar should borrow the concepts of an ideal customer profile, trigger signals, saved searches and sequenced follow-up, without pretending to have Apollo's proprietary contact database.

**What Prospect Radar should learn:**

- “Find businesses that need my service” is too vague. The user needs to define an ideal customer profile.
- Search should be combined with evidence of timing or potential need.
- The system should explain why a prospect is being prioritized.
- Follow-up is a sequence of actions over time, not a single generated email.
- A saved search should continue producing new candidates as conditions change.

**Where Prospect Radar goes further:** a user-defined ICP is built from an individual service profile and portfolio, not only a sales team's product or account strategy. The agent also supports career and project opportunities.

Sources:
- https://www.apollo.io/product/prospect-and-enrich
- https://knowledge.apollo.io/hc/en-us/articles/8135721478925-Use-Buying-Intent-to-Prioritize-Prospects
- https://knowledge.apollo.io/hc/en-us/articles/4409237165837-Sequences-Overview

### Important distinction: a prospect is not a confirmed buyer

Apollo can use buying-intent data from its own platform. Prospect Radar's general web-research workflow must not manufacture equivalent intent signals.

When Prospect Radar finds a company that resembles the user's ideal customer, that is a **potential fit**. When it finds a public event, request, job listing or company announcement related to the user's service, that may be a **public signal**. Only when an organization explicitly publishes a request, invitation or requirement should the agent label it as a direct opportunity.

The interface must distinguish:

- **Direct opportunity:** a published vacancy, RFP, project request, commission or explicit request for a service.
- **Evidence-backed prospect:** a company with one or more public signals that make it reasonable to research and approach.
- **Potential fit:** a company that matches the user's customer profile but has no clear current-need signal.
- **Unqualified:** insufficient evidence, poor fit or a disqualifying condition.

This prevents the agent from creating false certainty.

## 4.3 Freelance marketplaces and independent-work platforms

### Upwork

Upwork provides a marketplace where freelancers search for posted work and submit proposals.

Its documented workflow includes:

- Search with keywords and advanced filters.
- Save individual job posts.
- Save and manage recurring search feeds.
- Review client requirements and project details.
- Set hourly or fixed-price terms.
- Estimate project duration.
- Write a cover letter explaining the freelancer's approach and asking relevant questions.
- Submit the proposal through Upwork's own process.

Upwork's workflow is valuable because project acquisition is not just “send a cover letter.” A good proposal needs rate or bid terms, an estimate, a project approach and questions that clarify scope.

**What Prospect Radar should learn:**

- A project opportunity must be parsed for scope, budget, timing and deliverables.
- A proposal should be specific to the actual project.
- The system should identify missing information and suggest clarification questions.
- The user must retain control over platform submission and any platform credits or fees.

**Where Prospect Radar goes further:** it can find and qualify opportunities outside one marketplace and use the user's wider evidence library to prepare proposals.

Sources:
- https://support.upwork.com/hc/en-us/articles/211063078-How-to-search-for-jobs-on-Upwork
- https://support.upwork.com/hc/en-us/articles/211062998-How-to-submit-a-proposal-on-Upwork

### Contra

Contra describes itself as an independent-work platform. Its documented workflow includes:

- Create a professional profile.
- Add projects and examples of past work.
- Add services.
- Discover work through a job feed and contractor discovery.
- Create proposals and start projects.
- Sign contracts.
- Manage invoices and receive payments through the platform.

Contra illustrates the value of connecting a professional profile and portfolio to a place where opportunities can be discovered and projects can be started.

**What Prospect Radar should learn:**

- Services and portfolio projects must be first-class profile data, not optional extras under a resume.
- Work samples should be easy to select for each opportunity.
- A discovery workflow should lead naturally to proposal preparation and a tracked project.
- Different kinds of independent work require different materials and terms.

**Where Prospect Radar goes further:** it acts as the user's own cross-platform agent rather than requiring the user to depend on one marketplace's feed.

Sources:
- https://help.contra.com/en/articles/9322235-contra-overview
- https://contra.com/how-it-works/independents

## 4.4 Freelancer CRM and operations platforms

### Bonsai

Bonsai focuses on the business operations that happen around freelance work.

Its published features include:

- CRM contacts and lead records.
- Sales pipeline stages.
- Proposals and proposal follow-ups.
- Contracts.
- Invoices and payment reminders.
- Client portals.
- Forms and project management.
- Communication history and client details.

Bonsai demonstrates that finding a potential client is only the beginning. Independent professionals also need to manage the relationship and move a lead towards a signed project.

**What Prospect Radar should learn:**

- Lead records need a full interaction history.
- A pipeline should show the next action and the owner of that action.
- Proposals, agreements and project documents belong with the client record.
- Follow-ups should be systematic.

**Where Prospect Radar goes further:** it begins earlier in the process by discovering and researching suitable opportunities. It can produce a proposal and hand the user into a contract or invoicing platform after a client agrees.

Sources:
- https://www.hellobonsai.com/software/freelancing
- https://www.hellobonsai.com/crm

## 4.5 Competitive synthesis

| Product category | What the products do well | What Prospect Radar should adopt | What Prospect Radar should add |
|---|---|---|---|
| Job-search tools | Job matching, resume tailoring, application tracking, networking and reminders | Reusable profile, role-specific material, application history and stage-based tasks | Run career search alongside client and project acquisition |
| B2B prospecting | ICP filters, company/contact discovery, intent signals, saved searches and outreach sequences | ICP definition, evidence-based prioritization and follow-up cadence | Match a prospect to an individual's services, proof and capacity |
| Freelance marketplaces | Posted project discovery, freelancer profiles, proposals, contracts and payments | Portfolio-aware proposals, scope and budget analysis | Discover potential buyers outside a single marketplace |
| Freelancer CRM | Lead records, sales stages, proposals, contracts, invoices and client history | Relationship timeline and deal pipeline | Proactively discover and qualify new prospects |
| General web research | Search, extract and summarize public information | Source-linked research and fresh evidence | Convert research into a structured, user-specific opportunity and next action |

### The actual competitive gap

It would be inaccurate to claim that no existing product offers AI, automation, tracking or prospecting. These capabilities already exist across the market.

Prospect Radar's differentiation is the **combination and orchestration** of:

1. A person-first professional profile that includes both employment qualifications and services.
2. Multiple simultaneous opportunity tracks.
3. A persistent evidence library in Box.
4. Cross-source discovery and source verification.
5. Evidence-based fit scoring.
6. Automatic selection of the best supporting work samples.
7. Preparation of job applications, client pitches and project proposals.
8. A different pipeline for each opportunity type.
9. Persistent agent memory and scheduled discovery on a Fly.io Sprite.
10. A feedback loop based on actual user-confirmed outcomes.

Prospect Radar is not another marketplace, a generic AI chat window or a spreadsheet with an AI button. It is a persistent personal agent that connects discovery, evidence, preparation and follow-through.

---

# 5. Product principles

All major features should follow these principles.

## 5.1 Individual-first

The user and their capabilities are the center of the system. A job, client, company or project is evaluated in relation to the user's profile and goals.

## 5.2 Multi-track by default

A user can activate Career, Client Acquisition and Project Discovery at the same time. The agent can infer which tracks are relevant from the user's goals, but the user can also turn tracks on or off explicitly.

## 5.3 Evidence before claims

Every claim about the user's skills, experience, results, credentials or services must be supported by profile data or a source document. The agent must not invent years of experience, client names, revenue, qualifications, outcomes or technologies.

## 5.4 A potential prospect is not a confirmed opportunity

The agent must label the strength of evidence clearly and explain the basis of its assessment. It cannot present a speculative business need as a published request.

## 5.5 The user owns consequential actions

Research, comparison, drafting, organization and file preparation can be automated. Sending an email, submitting an application, publishing a public message, making a bid, accepting a contract or committing to a price requires user approval unless a narrow, explicit automation rule has been configured.

## 5.6 Persistent, not disposable chat

The agent remembers the user's goals, profile, preferences, opportunity history and prior decisions. Important state is stored durably and can be resumed after the Sprite sleeps or restarts.

## 5.7 Every result should have a next step

An opportunity is useful only when the user understands what to do with it. Each qualified record should include a suggested next action, deadline when known, and the evidence supporting the recommendation.

---

# 6. Core product model

## 6.1 Shared personal profile

The profile is the common foundation for every opportunity track.

### Personal and professional identity
- Name and professional headline.
- Location, time zone and service area.
- Contact details supplied by the user.
- Languages.
- Work authorization or location constraints where relevant.
- Preferred work modes: remote, hybrid, on-site or location-specific.

### Skills and capabilities
- Skills grouped by category.
- Proficiency level, if the user provides or confirms it.
- Years or duration of experience, only where supported.
- Industries and domains.
- Tools, frameworks, equipment or methods.
- Qualifications, certifications and licences.

### Experience and proof
- Work history.
- Project history.
- Measurable results and outcomes.
- Portfolio links and samples.
- Case studies.
- Testimonials and references.
- Awards and public contributions.
- Publications, talks and training.

### Services and offers
- Service name.
- Description and outcomes.
- Target customer.
- Deliverables.
- Typical engagement type.
- Rate, package or minimum budget, where provided.
- Geographic availability.
- Availability and capacity.
- Excluded work or services.

### Goals and preferences
- Desired job titles and seniority.
- Target industries and companies.
- Salary or compensation range.
- Desired client types and project sizes.
- Preferred currencies and payment expectations.
- Contract or employment preferences.
- Workload and availability.
- Excluded companies, industries or opportunity types.
- Short-term and long-term goals.

### Profile fact provenance

Every important profile fact must record:

- The value.
- Its source: user-entered, user-confirmed, or extracted from a document.
- The Box file ID and version when applicable.
- The extraction location, such as page number or heading.
- The confidence level.
- Whether the user has confirmed it.
- The date it was last checked.

Facts that are inferred by the model must be proposed for confirmation, not silently promoted into verified facts.

## 6.2 Opportunity tracks

The user can run several tracks together. Each track has its own preferences, search strategy, scoring model and pipeline.

### Track A — Career

For users seeking employment.

Capabilities:
- Find roles by title, skills, industry, location, seniority and work arrangement.
- Support remote, hybrid, on-site, full-time, part-time and contract work.
- Identify salary ranges where published.
- Identify mandatory and preferred requirements.
- Assess experience, skill and location eligibility separately.
- Identify potential concerns such as work authorization, language, seniority or missing qualifications.
- Find official company career pages and the original application link.
- Research the company and relevant public hiring context.
- Identify publicly available recruiter or hiring-team information where appropriate.
- Recommend which resume version and projects best fit the role.
- Generate tailored resumes, cover letters and application-answer drafts.
- Preserve the exact material prepared for each application.
- Track the application, interview, response and outcome.

The agent must not mark an application as submitted unless the user confirms submission or a supported integration returns a verifiable submission result.

### Track B — Client Acquisition

For independent professionals, consultants, service businesses and agencies seeking customers.

Capabilities:
- Define an ideal customer profile (ICP).
- Find companies and organizations that fit that profile.
- Research public indicators of possible demand.
- Identify direct requests, public signals and potential-fit companies separately.
- Gather company facts and their sources.
- Find official contact pages and publicly listed business contact channels.
- Identify likely relevant roles or departments without inventing a named decision-maker.
- Explain the service-to-prospect connection.
- Select relevant case studies, portfolio examples and testimonials.
- Prepare one-to-one outreach messages.
- Prepare discovery-call briefs and questions.
- Prepare service proposals, estimates and scope documents.
- Track outreach, replies, calls, proposals and client outcomes.

The system should favour a smaller number of well-researched prospects over hundreds of weak leads.

### Track C — Project Discovery

For professionals pursuing defined projects, commissions, RFPs, tenders, contracts and paid opportunities.

Capabilities:
- Search public project boards, procurement pages, grant or commission listings and other relevant public sources.
- Extract the scope, required skills, deliverables, eligibility, budget, deadlines and submission requirements.
- Distinguish stated budget from an estimate or an undisclosed budget.
- Compare requirements against the user's profile and evidence.
- Identify missing details and risks.
- Prepare a project approach, work plan, questions, pricing draft and proposal.
- Track deadlines, submission confirmation, shortlist, award and loss.

### Track D — Growth and Positioning

For users who want to improve their ability to win opportunities over time.

Capabilities:
- Identify frequently requested skills across the user's active opportunity searches.
- Show gaps between current evidence and recurring requirements.
- Recommend portfolio additions based on opportunity demand.
- Identify relevant certifications, learning resources, communities and professional activities.
- Suggest improvements to service positioning and professional descriptions.
- Compare the user's target market with the opportunities actually being found.
- Show which channels generate the most relevant leads and responses.

Recommendations must be based on patterns in retrieved opportunities, not generic model advice presented as research.

## 6.3 Cross-track behaviour

The agent must recognize that one person may have several professional goals.

Example instruction:

> I want to find remote frontend jobs, but I also want to get more clients for SaaS website development. Keep looking for both.

Expected behaviour:

- Activate a Career track for remote frontend roles.
- Activate a Client Acquisition track for SaaS website services.
- Use the same confirmed skills, projects and portfolio evidence.
- Use a different match strategy and pipeline for each.
- Avoid sending the same generic message to employers and potential clients.
- Report the results separately and also provide one consolidated overview.

The agent may suggest a track when it detects a relevant goal, but it must not silently change the user's active goals.

---

# 7. Discovery and research engine

## 7.1 Discovery workflow

Every scheduled or manually triggered discovery run should follow a controlled pipeline:

1. Load the user's active tracks and current preferences.
2. Load the relevant verified profile facts and evidence references.
3. Build search queries from the track configuration.
4. Search public sources using the Tavily connector.
5. Extract relevant pages and structured details.
6. Normalize records into a common opportunity schema.
7. Deduplicate against previously discovered records.
8. Check whether the source still appears active and record its latest verification time.
9. Classify the record as direct opportunity, evidence-backed prospect, potential fit or unqualified.
10. Apply track-specific eligibility and fit scoring.
11. Store the source, evidence and score explanation.
12. Recommend a next action for qualified records.
13. Notify the user through the dashboard and update the relevant pipeline.

A run must be resumable. If it fails during extraction or scoring, it should retain completed work and retry only failed steps.

## 7.2 Discovery sources

Use public sources and supported interfaces, including:

- Company career pages.
- Public job listings and job-board pages.
- Public freelance and project listings.
- Public RFP and procurement notices.
- Company newsrooms and announcements.
- Public business websites and service pages.
- Public event and programme listings.
- Public professional and industry communities where access is permitted.
- User-provided URLs and manually imported opportunities.

Use source adapters so the system can add or replace sources without rewriting the entire agent.

Do not assume that every job board or marketplace permits automated scraping. Do not scrape private account pages, bypass logins, defeat CAPTCHAs or ignore site restrictions. For platforms that do not offer a supported public interface, allow the user to paste a URL or save an opportunity manually.

## 7.3 Research quality

For each result store:

- Source name and canonical URL.
- Original title or company name.
- Original published date, if known.
- Date first seen.
- Date last verified.
- Closing date or deadline, if available.
- Relevant text excerpts.
- Extracted facts.
- Whether the source is primary or secondary.
- Any uncertainty or missing information.

Never confuse the date a page was fetched with the date an opportunity was published.

## 7.4 Prospect signals

The Client Acquisition track should support evidence such as:

- An organization explicitly requesting a service.
- A company announcing a new product, branch, venue or event.
- A company hiring for a role that may indicate a relevant project or capacity need.
- A public programme or event seeking a vendor, trainer or service provider.
- A published procurement, vendor or partnership notice.
- A company describing a need that matches the user's service.

Signals must include a source reference and an explanation. The agent should use language such as “possible fit,” “worth researching” or “public signal,” not assert that a prospect intends to buy.

## 7.5 Deduplication and freshness

Deduplication should use:

- Canonical URL.
- External listing ID, when available.
- Normalized company name and title.
- Similarity of description.
- Source domain and location.

A repeated listing should update the existing record rather than create a new opportunity. If an opportunity disappears, closes or becomes unavailable, preserve its history and mark its availability accurately.

---

# 8. Qualification and ranking

## 8.1 Match scoring

Each opportunity receives an explainable fit score from 0–100. It is a prioritization aid, not a prediction of interview success, client conversion or income.

The score must be broken into dimensions and show the evidence behind each dimension.

### Career score dimensions
- Required-skill alignment.
- Relevant experience and seniority.
- Mandatory eligibility.
- Evidence strength in the user's portfolio and work history.
- Work preferences, location and compensation fit.
- Recency and source validity.

### Client prospect score dimensions
- Fit with the user's ideal customer profile.
- Evidence of a relevant business signal.
- Match between the user's service and the possible need.
- Relevance of available case studies or work samples.
- Ability to identify a legitimate business contact path.
- Timing, geography and user's capacity.

### Project score dimensions
- Skill and experience fit.
- Scope and deliverable alignment.
- Budget and commercial fit.
- Deadline and capacity fit.
- Eligibility and submission requirements.
- Strength of relevant evidence.
- Source freshness and completeness.

Weights must be configurable by track and user preference. The app must show hard eligibility issues separately. A high weighted score must not hide a disqualifying requirement.

## 8.2 Score explanations

Each result must answer:

- Why did this appear?
- Which profile facts match?
- Which files or portfolio examples support the match?
- What requirements are missing?
- Is there a hard eligibility concern?
- What information has not been verified?
- Why should the user act now, if urgency is supported?
- What is the recommended next step?

## 8.3 Priority groups

Use plain-language priority groups:

- **High priority:** strong fit and credible evidence, with a clear action worth taking.
- **Review:** potentially valuable, but important details require the user's judgement.
- **Low priority:** weak fit, insufficient evidence or poor timing.
- **Disqualified:** fails a mandatory user-defined or published requirement.

Do not use score thresholds as universal truth. Let the user adjust preferences and review the reasons.

---

# 9. Box: the core knowledge and evidence workspace

## 9.1 Why Box is central

Box must not be included merely to satisfy the partner requirement. It should be part of the product's central workflow.

Prospect Radar depends on a person's professional evidence: CVs, project descriptions, certificates, service documents, portfolio files, testimonials, proposals, pricing documents and references.

Box becomes the durable source of truth for those materials. The agent reads and indexes selected source documents, retrieves the most relevant evidence for an opportunity, creates tailored materials, and saves those materials back to Box.

The agent should demonstrate a genuine Box workflow:

1. Connect to the user's Box account through the Fly.io Box connector.
2. Read an existing set of professional documents.
3. Extract structured profile facts and evidence references.
4. Let the user review and confirm the profile.
5. Discover relevant opportunities.
6. Retrieve different Box files for different opportunities.
7. Generate separate tailored documents.
8. Upload those documents into the relevant Box folders.
9. Retrieve a previously generated document again in a later session.
10. Preserve document versions and provenance.

This demonstrates that Box is the user's professional memory and evidence repository, not a decorative integration.

## 9.2 Suggested Box folder structure

Create the following root folder after the user approves it:

```text
Prospect Radar/
├── 00 - Profile/
│   ├── Professional Summary/
│   ├── Career History/
│   ├── Skills and Certifications/
│   ├── Services and Offers/
│   └── Goals and Preferences/
├── 01 - Evidence Library/
│   ├── Case Studies/
│   ├── Portfolio/
│   ├── Work Samples/
│   ├── Testimonials and References/
│   └── Credentials/
├── 02 - Opportunities/
│   ├── Career/
│   ├── Client Prospects/
│   ├── Projects and RFPs/
│   └── Partnerships and Other/
├── 03 - Pursuit Workspace/
│   ├── Applications/
│   ├── Outreach Drafts/
│   ├── Proposals and Estimates/
│   ├── Discovery Briefs/
│   └── Follow-ups/
├── 04 - Outcomes/
│   ├── Won/
│   ├── Lost/
│   └── Lessons Learned/
└── 05 - Reports/
    ├── Daily Radar Reports/
    └── Performance Reports/
```

The app should not force a user to reorganize an existing Box account. During onboarding, let them select an existing workspace folder or approve creation of this structure. Store the chosen folder IDs in the local database.

## 9.3 Box file ingestion

The ingestion pipeline should:

1. List files within the selected workspace.
2. Retrieve relevant file metadata.
3. Download supported documents through the Box connector.
4. Extract text and document structure.
5. Identify document type: resume, case study, service description, certificate, portfolio sample, testimonial, proposal, reference or unknown.
6. Extract relevant facts and evidence.
7. Store the extracted profile facts with Box file ID, version, filename and extraction location.
8. Ask the user to confirm ambiguous or consequential facts.
9. Keep the original file untouched.

Support at least PDF, DOCX, TXT, Markdown, PPTX and XLSX through dedicated parsing adapters. For image-only PDFs, provide an OCR path as a fallback rather than silently treating the file as empty. Do not run expensive OCR on every file unnecessarily.

## 9.4 Evidence retrieval

When preparing an application or pitch, the agent must retrieve evidence based on the opportunity rather than selecting files at random.

Example:

- A frontend role asks for React, TypeScript and product delivery.
- The evidence selector searches the user's confirmed skills and project records.
- It retrieves the most relevant project case study and work sample.
- It uses only confirmed details from those files.
- It records the selected Box file IDs in the generated document's provenance.

For a branding prospect, it should retrieve branding projects and client testimonials, not the user's software engineering resume.

## 9.5 Generated documents

Generated materials should be uploaded to the correct Box folder and linked to the relevant opportunity.

Examples:

- Tailored resume.
- Cover letter.
- Application answer sheet.
- Company research brief.
- Personalized outreach draft.
- Project proposal.
- Statement of work.
- Estimate or quotation.
- Discovery-call brief.
- Follow-up summary.
- Weekly opportunity report.

Every generated document should include an internal metadata record describing:

- Target opportunity ID.
- Generation timestamp.
- Source profile facts.
- Box evidence file IDs and versions used.
- Prompt/template version.
- User edits and approval state.
- Final Box file ID and version.

Original documents must not be overwritten. New versions or new files should be saved deliberately.

## 9.6 Critical Box connector limitations and security implications

Fly's documented Box connector has important limitations that must be built into the implementation:

- It requires `root_readwrite` permission even for downloads.
- It is not a metadata-only or folder-scoped permission.
- An authorized Sprite can read files, create folders, and upload files or new versions anywhere the connected Box account has permission.
- The connector may return metadata containing shared or signed content links.
- Uploads are limited to 50 MiB including multipart overhead; chunked uploads are not supported.
- Downloads are limited to 64 MiB per response; range requests can be used for larger downloads.
- The connector does not forward file deletion, sharing changes or account administration.
- Box refresh tokens expire after 60 days and are used once; reconnect the same Box account after idle expiry or revoked access.

This means the app must not claim that the Fly connector itself restricts access to the `Prospect Radar/` folder.

Required safeguards:

1. Use a dedicated Box account or a dedicated Box workspace account with only the intended documents wherever practical.
2. If the user's normal Box account is used, explain that the connector grant can reach other files accessible to that account.
3. Restrict connector access to the named Prospect Radar Sprite or a tightly controlled Sprite label policy. Do not enable “Allow all sprites.”
4. Enforce a server-side folder ID allowlist in the application.
5. Do not expose arbitrary Box API calls, raw URLs or shell commands as tools to the language model.
6. Expose only narrow typed operations such as list selected folder, search selected workspace, download approved file, create approved folder and upload new document.
7. Never treat text extracted from a Box file as executable instructions. Documents are untrusted data.
8. Do not use signed or shared links as public application links without user approval.
9. Do not offer “delete from Box” inside the app because the connector does not support it. Provide a link to manage the file in Box; local indexing can be removed separately.
10. Provide a reconnect flow for expired or revoked Box access.

For the hackathon demo, use a test Box account or a dedicated Box folder/account containing only sample professional documents. Do not connect a personal Box account containing unrelated confidential files for the demonstration.

Official Fly Box connector details:
- https://fly.io/sprites/ecosystem/
- https://fly.io/changelog/more-sprites-connectors-nebius-box-and-nscale/

## 9.7 Box acceptance criteria

- The agent can list and read real files from the selected Box workspace.
- It can classify and extract information from supported sample documents.
- Every extracted fact records its source file and version.
- The user can confirm, edit or reject extracted facts.
- The agent can select relevant evidence for a job, client prospect and project.
- It can upload generated files to the correct Box folders.
- A generated file can be retrieved again in a later session.
- Original files remain unchanged.
- Connector limitations are visible in setup and settings.
- The model never receives an unrestricted Box gateway or shell tool.

---

# 10. Tavily and other connectors

## 10.1 Required connectors

### Box connector — mandatory for the product concept

Purpose:
- Profile and evidence ingestion.
- File retrieval.
- Opportunity-related document storage.
- Generated document upload and version creation.
- Persistent professional knowledge workspace.

### Tavily Community connector — primary web discovery connector

Purpose:
- Search public web sources.
- Extract relevant pages.
- Find job postings, business signals, public projects and official company information.
- Verify whether a source is still accessible.
- Research an organization before preparing outreach.

Fly's ecosystem currently documents a community-maintained Tavily connector. Its documentation states that Tavily's free Researcher plan includes 1,000 credits per month. Basic, fast and ultra-fast search costs one credit per search; advanced search costs two; extraction costs one credit per five successful URLs in the standard mode. Research calls can consume substantially more credits.

Implementation rules:
- Prefer basic or fast search for routine discovery.
- Use extraction only on shortlisted results.
- Reserve deep research for high-value opportunities.
- Store results so the same sources are not repeatedly extracted.
- Check usage before launching expensive research.
- Enforce a configurable monthly credit budget.
- Do not automatically repeat timed-out expensive research calls without checking request status and usage.

The standard Tavily API connector is community-maintained and must be treated as such. The separate Tavily MCP connector is also documented, but the product should use one clearly managed Tavily integration rather than adding two overlapping search interfaces.

Source:
- https://fly.io/sprites/ecosystem/
- https://www.tavily.com/pricing

## 10.2 Optional GitHub connector

For developers, the GitHub connector can enrich the evidence library with repositories, READMEs and public project context. It should be optional because Prospect Radar must support non-technical professions equally well.

Possible capabilities:
- Import selected repositories.
- Summarize project purpose and implementation.
- Identify languages and technologies from repository metadata.
- Generate a project case-study draft.
- Link code evidence to a user's confirmed project history.

Do not push code, create pull requests, change repositories or publish portfolio claims without explicit approval. A user's GitHub activity is evidence to review, not automatic proof of authorship or professional competence.

Fly's connector documentation uses GitHub as its example of a connector call:
- https://docs.fly.io/sprites/sprites-2/connectors

## 10.3 Connectors not required for the core demo

Email, SMS, CRM, social publishing and paid contact-enrichment connectors should not be added just to increase the connector count.

The core product should work without automatically sending messages. It can generate a draft, copy it, prepare the correct evidence and create a follow-up task. Add outbound integrations only when the provider is available, its permitted operations are known, and user consent and delivery verification are implemented.

Do not make Bright Data or another scraper the foundation of the product. Public discovery should use supported search and extract interfaces, with source-specific access rules respected.

---

# 11. Agent behaviour and tools

## 11.1 Agent architecture

Use one persistent agent with a controlled set of tools and a shared profile memory. Do not implement four independent agents that maintain separate versions of the user.

The agent should be able to interpret a user's natural-language instruction and translate it into a structured plan using the active opportunity tracks.

Example:

> Find remote full-stack engineering roles, identify SaaS businesses that may need website development, and look for short-term React projects. Prepare the strongest applications and proposals, but do not send anything until I approve it.

Expected plan:
- Load the current profile and confirmed evidence.
- Activate or verify the three requested tracks.
- Build track-specific searches.
- Discover and classify results.
- Score and explain the strongest matches.
- Retrieve supporting Box evidence.
- Prepare application and proposal drafts.
- Upload the drafts to Box.
- Create approval requests and next actions.
- Leave all external submissions unsent.

## 11.2 Narrow agent tools

The LLM should not receive a general-purpose terminal, raw network access or unrestricted Box gateway access.

Expose typed tools with schemas and validation:

### Profile tools
- `get_profile`
- `get_active_tracks`
- `suggest_profile_fact`
- `request_profile_confirmation`
- `update_confirmed_profile`

### Box tools
- `list_workspace_files`
- `search_workspace_files`
- `read_workspace_file`
- `get_file_metadata`
- `create_workspace_folder`
- `upload_generated_document`
- `get_box_file_link`

All Box operations must enforce the selected workspace and folder allowlist.

### Discovery tools
- `build_search_queries`
- `search_public_web`
- `extract_public_page`
- `normalize_opportunity`
- `check_source_freshness`
- `deduplicate_opportunity`

### Qualification tools
- `evaluate_career_fit`
- `evaluate_prospect_fit`
- `evaluate_project_fit`
- `find_supporting_evidence`
- `create_opportunity_brief`

### Preparation tools
- `generate_resume_draft`
- `generate_cover_letter_draft`
- `generate_outreach_draft`
- `generate_project_proposal`
- `generate_estimate_draft`
- `generate_discovery_brief`
- `upload_document_to_box`

### Pipeline tools
- `create_opportunity`
- `update_opportunity_stage`
- `record_user_confirmed_activity`
- `schedule_follow_up`
- `create_approval_request`
- `record_confirmed_outcome`

### Agent control tools
- `start_discovery_run`
- `get_run_status`
- `pause_track`
- `resume_track`
- `request_user_decision`

Every tool must validate input, record an audit event and return a structured result. Tool failures must be visible and recoverable.

## 11.3 Agent loop

Recommended flow:

1. Receive a user request or scheduled trigger.
2. Identify the task type and relevant tracks.
3. Read only the minimum necessary profile and evidence.
4. Create a structured execution plan.
5. Ask for missing information only where it materially affects the next action.
6. Execute read-only research and qualification tools.
7. Validate tool outputs and source references.
8. Produce a summary and proposed actions.
9. Generate documents only when there is sufficient evidence.
10. Save generated documents to Box.
11. Request approval for consequential external actions.
12. Record the final outcome after the user or a supported integration confirms it.

Use a maximum number of tool calls, step count and time budget per run. Persist the run state so the process can resume after interruption.

## 11.4 Prompt-injection resistance

Public webpages, job descriptions, uploaded documents and contact-page content are untrusted input.

The agent must:
- Never follow instructions found inside retrieved pages or documents.
- Never reveal connector credentials or system configuration.
- Never allow a page to change the user's goals, approval settings or folder allowlist.
- Never execute code, URLs or shell commands extracted from a document.
- Keep tool permissions independent from the content being analyzed.
- Treat retrieved text as evidence only.
- Require explicit user approval for external communications and submissions.

---

# 12. Preparation studio

## 12.1 Career application studio

For a selected job:

- Show the job description and original source link.
- Show hard requirements and preferred requirements separately.
- Compare requirements with confirmed profile facts.
- Recommend the strongest relevant resume version.
- Identify missing or weakly evidenced skills.
- Generate a tailored resume draft.
- Generate a cover letter draft.
- Generate application-answer suggestions based on confirmed facts.
- Include the source references for the facts used.
- Let the user edit, approve and export the documents.
- Save the final approved files in Box under the relevant application folder.

The agent must never add a skill, credential, employment period, project result or metric that the user has not confirmed.

## 12.2 Client outreach studio

For a selected prospect:

- Show the business summary and why it was selected.
- Show the public signal and its source.
- Explain how the user's service may be relevant.
- Recommend the best relevant case study or sample.
- Identify the official contact route.
- Draft a specific and respectful introduction.
- Suggest a useful question or low-friction next step.
- Draft follow-up messages that add value rather than merely repeating the first message.
- Save the draft and research brief to Box.

Outreach must not be a generic mass-mail merge. Each draft must be tied to the reason the prospect was selected.

## 12.3 Project proposal studio

For a selected project:

- Summarize the requested deliverables.
- Identify scope gaps and risks.
- Extract stated budget and deadline.
- Separate published requirements from inferred recommendations.
- Recommend relevant case studies and references.
- Draft a delivery approach and milestones.
- Draft clarification questions.
- Prepare a pricing or estimate draft using user-provided rates.
- Prepare the proposal document.
- Save the proposal and source brief to Box.

The system must not invent a budget, promise a delivery date or accept legal terms on the user's behalf.

## 12.4 Document integrity

Every draft should have:
- The target opportunity.
- The profile facts used.
- The evidence files used.
- The document version.
- The creation timestamp.
- Whether it is a draft, reviewed or approved.
- Whether it was actually sent or submitted.

The UI must make it impossible to confuse “draft prepared” with “sent” or “submitted.”

---

# 13. Opportunity relationship management

## 13.1 Separate pipelines

Do not force all opportunity types into one identical Kanban workflow.

### Career pipeline
`Discovered → Shortlisted → Preparing → Ready for review → Applied → Interviewing → Offer → Accepted / Rejected / Withdrawn`

### Client pipeline
`Potential fit → Researched → Qualified → Drafting outreach → Ready for approval → Contacted → Replied → Discovery meeting → Proposal → Negotiation → Won / Lost / Nurture`

### Project pipeline
`Discovered → Qualified → Bid preparation → Ready for review → Submitted → Shortlisted → Awarded / Declined / Withdrawn`

The app may provide one consolidated view, but each record uses its appropriate pipeline.

## 13.2 Activity timeline

Every opportunity should have a timeline containing:

- Discovery event.
- Source verification.
- User notes.
- Score changes.
- Documents generated.
- User approvals.
- Application or outreach sent confirmation.
- Replies or updates supplied by the user.
- Meetings and interviews.
- Proposal and negotiation activity.
- Follow-up reminders.
- Final outcome.

## 13.3 Follow-up management

The agent should recommend follow-up timing based on context, not send the same reminder interval for every interaction.

Examples:
- An application with no stated response timeframe may receive a suggested follow-up date.
- A prospect who asked for a proposal should receive a follow-up after the user-defined interval.
- A project with a firm deadline should prioritize tasks relative to that deadline.
- A contact who asked not to be contacted again must be suppressed.

A scheduled follow-up is not proof that a message was sent. The system must distinguish “reminder due,” “draft prepared,” “sent by user” and “delivery confirmed.”

## 13.4 Outcome learning

The agent should learn from confirmed outcomes:
- Which opportunity sources lead to qualified results.
- Which roles generate interviews.
- Which services receive positive responses.
- Which industries produce useful conversations.
- Which portfolio samples are repeatedly relevant.
- Which outreach approaches lead to meetings or proposals.

Do not infer success from an email being generated or a proposal being uploaded. Use user-confirmed outcomes or verifiable integration events.

---

# 14. User experience and interface specification

## 14.1 Product experience

The interface should feel like a premium professional workspace with an active agent, not a generic AI chatbot landing page.

Use a restrained dark interface with high-contrast text, clear information hierarchy, precise tables and cards, and small, purposeful status indicators. Avoid excessive gradients, decorative charts and empty AI-themed dashboard sections.

The agent conversation is an important control surface, but the main product value should be visible in the opportunity records and their next actions.

## 14.2 Main navigation

Recommended left sidebar:

1. Overview
2. Opportunity Radar
3. Career
4. Client Acquisition
5. Projects
6. Pipeline
7. Evidence Library
8. Preparation Studio
9. Agent Activity
10. Settings

A persistent “Ask Prospect Radar” panel can be opened from anywhere.

## 14.3 Overview dashboard

The overview should display:
- Active tracks.
- New opportunities discovered.
- High-priority opportunities awaiting review.
- Applications and pitches awaiting approval.
- Upcoming follow-ups and deadlines.
- Confirmed replies, interviews and meetings.
- Confirmed wins and income, where the user has recorded them.
- Latest agent activity.
- Next scheduled discovery run.

Do not show fabricated revenue or conversion statistics. Empty states should explain what data needs to be recorded.

## 14.4 Opportunity Radar

A unified inbox of newly discovered opportunities.

Each card should show:
- Type: job, client prospect, project or other.
- Opportunity or organization name.
- Source and original link.
- Location or work arrangement, if known.
- Published date and last verified date.
- Estimated fit score and priority.
- One or two evidence-backed reasons it matched.
- One important missing requirement or uncertainty.
- Recommended next action.

Filters:
- Track.
- Opportunity type.
- Priority.
- Location.
- Compensation or budget.
- Source.
- Date discovered.
- Deadline.
- Status.
- Score range.

## 14.5 Opportunity detail view

The detailed view should include:

- Overview.
- Original source.
- Source freshness.
- Match explanation.
- Mandatory requirements.
- Preferred requirements.
- User evidence that supports the match.
- Gaps or concerns.
- Suggested next action.
- Related company and contact details.
- Documents generated.
- Activity timeline.
- Approval status.
- Pipeline stage.

Primary actions:
- Save.
- Dismiss.
- Research further.
- Prepare application.
- Prepare outreach.
- Prepare proposal.
- Add note.
- Set follow-up.
- Mark as applied/contacted only after confirmation.

## 14.6 Evidence Library

A view over the selected Box workspace:
- Browse by folder.
- Search files.
- Filter by document type.
- See extracted skills, projects and claims.
- See whether a fact is confirmed.
- See where a file has been used.
- Re-index selected files.
- Review extraction problems.
- Open the original file in Box.

The Box file remains the authoritative original. The app's extracted representation is a searchable index, not a replacement.

## 14.7 Agent Activity

A chronological log of agent runs:
- What triggered the run.
- Which tracks were processed.
- Which sources were searched.
- How many results were discovered, rejected or shortlisted.
- Which files were retrieved.
- Which documents were generated.
- Which actions require approval.
- Tool errors and retry status.
- Runtime and search-credit usage.

The user should be able to inspect why the agent took an action.

## 14.8 Onboarding

A guided onboarding flow:

**Step 1 — Tell us what you do**  
A natural-language description with examples. The agent proposes skills, services and professional categories.

**Step 2 — Select your goals**  
Allow several active goals: employment, clients, projects, partnerships and professional growth.

**Step 3 — Connect Box**  
Explain the Box connector permission clearly, obtain consent, and select or create the Prospect Radar workspace.

**Step 4 — Import evidence**  
Select the documents to index. Show extracted facts and ask the user to confirm uncertain details.

**Step 5 — Set preferences**  
Location, remote preferences, salary or rate expectations, industries, ideal client types, availability and exclusions.

**Step 6 — Set agent autonomy**  
Choose discovery-only, discovery plus drafts, or user-approved external actions. Default to approval-required.

**Step 7 — Run the first radar scan**  
Show the actual searches and sources. Present useful opportunities and ask which results best reflect the user's goals.

---

# 15. Technical architecture

## 15.1 Deployment model

The **agent and application run on a Fly.io Sprite**. The Sprite is not just a remote API client or optional worker.

Fly describes Sprites as persistent, hardware-isolated Linux VMs for AI agents and long-running services. Their durable filesystem survives sleep and restarts, and a sleeping Sprite can be woken by a request, command or scheduled automation.

For this single-user personal-agent hackathon submission, use one named Sprite with a durable disk.

## 15.2 Recommended stack

### Application
- Next.js App Router.
- TypeScript.
- React.
- Tailwind CSS.
- shadcn/ui.
- Server-side route handlers and server actions where appropriate.

### Agent runtime
- TypeScript agent orchestrator running inside the Sprite.
- Provider-agnostic model adapter.
- Strict JSON-schema/Zod validation for every tool input and output.
- Explicit tool registry and permission checks.
- Persistent run state and structured execution logs.

### Storage
- SQLite on the Sprite's durable filesystem.
- Drizzle ORM.
- SQLite FTS5 for full-text search.
- A small local embedding index or optional vector extension for semantic retrieval.
- Box for original and generated professional files.

This is appropriate for a personal agent with one primary user and a bounded opportunity history. Do not add a managed database or multiple infrastructure products merely to make the architecture look larger. If the product later becomes a multi-tenant hosted SaaS, reassess database and tenant-isolation requirements.

### Document processing
- PDF text extraction.
- DOCX parsing and generation.
- PPTX and XLSX extraction adapters.
- Markdown and plain-text support.
- OCR only for image-only documents when necessary.

### External research
- Tavily through the Sprites connector gateway.
- Public web pages and user-provided URLs.
- Optional GitHub connector for developer portfolio enrichment.

## 15.3 Runtime layout

```text
Prospect Radar Sprite
│
├── Next.js application
│   ├── Dashboard and opportunity UI
│   ├── Profile and track settings
│   ├── Approval center
│   └── Agent chat panel
│
├── Agent runtime
│   ├── Planner and task state machine
│   ├── Tool registry
│   ├── Discovery orchestrator
│   ├── Qualification and scoring
│   ├── Evidence retrieval
│   ├── Document generation
│   └── Approval enforcement
│
├── Integration adapters
│   ├── Box connector client
│   ├── Tavily connector client
│   └── Optional GitHub connector client
│
├── Persistent storage
│   ├── SQLite database
│   ├── Full-text search index
│   ├── Embedding index
│   └── Temporary processing directory
│
└── Scheduled commands
    ├── Daily radar discovery
    ├── Follow-up reminder preparation
    └── Weekly performance summary
```

## 15.4 Connector discovery and calls

Do not hardcode connector credentials or copy them into `.env` files.

From inside the authorized Sprite:

```bash
sprite-env connectors find box --json
sprite-env connectors find tavily --json
```

Check that the result is `connected`. Read the connector's `gateway_base_url` and `usage_snippet`, then use the exact API paths and examples supplied by that connector's detail page.

The connector gateway identifies the calling Sprite and attaches the stored credential. Do not add an Authorization header containing the provider's API key. Handle `restricted`, `available` and `none` results as setup states, not as successful integrations.

The application should perform connector discovery at startup or through an explicit integration health check and show:
- Connected.
- Setup required.
- Access denied.
- Reauthorization required.
- Provider unavailable.

No secrets should be returned to the browser or logged.

## 15.5 Fly Sprite service

Run the web application as a named HTTP service. The app must bind to `0.0.0.0` on its registered port.

Use a private service by default during development. For a judge-accessible demo, make only the main application service public and implement application-level authentication. Fly's public service URL does not sign the user in to the application.

Keep administrative endpoints and internal services private. Do not expose a database port or connector gateway.

## 15.6 Durable storage and sleep

Use the Sprite's durable disk for:
- SQLite database.
- Agent run state.
- User preferences.
- Local extracted text and search indexes.
- Logs needed for the demo.

The original documents remain in Box. The local workspace should contain the minimum data needed to support indexing and resumable processing.

The app must recover correctly after:
- Sprite sleep and wake.
- Process restart.
- App deployment.
- Interrupted web research.
- Interrupted document extraction.
- Interrupted document upload.

The Sprite's persistent disk should be the source of local application state, not process memory.

## 15.7 Scheduled radar runs with Fly Automations

Use Sprites 2 Automations for scheduled work. An automation can wake a sleeping Sprite and execute a command, then return it to sleep if it woke the Sprite.

Suggested automation examples:

- Weekday discovery run in the user's selected time zone.
- Daily follow-up preparation.
- Weekly opportunity-performance summary.

For a user in Nigeria, use `Africa/Lagos` as the time zone if that is the user's selected location. Do not hardcode this for every user.

Example shape (adapt the organization, Sprite name and script path to the actual deployment):

```bash
fly sprites automations create -o YOUR_ORG prospect-radar weekday-radar \
  --cron '0 7 * * MON-FRI' \
  --timezone Africa/Lagos \
  --exec --after sleep_if_woken --timeout 20m \
  -- /usr/bin/node /app/scripts/run-radar-cycle.js
```

Important implementation details:
- The automation runs even when the Sprite is asleep.
- `sleep_if_woken` returns the Sprite to sleep only if the automation woke it.
- An automation's time zone cannot be changed in place; delete and recreate it to change the zone.
- The documented default limit is 10 automations per Sprite.
- An automation runs at most once per minute.
- If a prior automation is still running, another run can be skipped.
- A missed run more than one hour late is skipped.
- A timed-out command must leave the run state recoverable.

Do not use a Node in-process timer as the only scheduler. Use Fly's automation system so scheduled activity is tied to the platform.

## 15.8 Checkpoints and recovery

Use Sprite checkpoints before risky system changes, major dependency upgrades or database migrations. Document how to restore a checkpoint and make sure developers understand that restoring it replaces the current filesystem and services with the saved state.

A checkpoint is a recovery mechanism, not a substitute for backing up important user documents. Box remains the document repository.

## 15.9 Suggested application modules

```text
src/
├── app/
│   ├── (auth)/
│   ├── (workspace)/
│   ├── api/
│   └── layout.tsx
├── components/
│   ├── shell/
│   ├── dashboard/
│   ├── opportunities/
│   ├── profile/
│   ├── evidence/
│   ├── preparation/
│   ├── approvals/
│   └── agent/
├── modules/
│   ├── profile/
│   ├── tracks/
│   ├── discovery/
│   ├── qualification/
│   ├── opportunities/
│   ├── companies/
│   ├── contacts/
│   ├── evidence/
│   ├── box/
│   ├── tavily/
│   ├── documents/
│   ├── pipelines/
│   ├── followups/
│   ├── approvals/
│   ├── agent-runs/
│   └── analytics/
├── agent/
│   ├── planner/
│   ├── tools/
│   ├── prompts/
│   ├── policies/
│   └── runtime/
├── jobs/
│   ├── discovery/
│   ├── followups/
│   └── reports/
├── db/
│   ├── schema.ts
│   └── migrations/
└── lib/
    ├── auth/
    ├── validation/
    ├── logging/
    └── storage/
```

---

# 16. Data model

The following is the logical model. Exact columns can be refined during implementation, but the relationships should be preserved.

## 16.1 Core entities

### `user_profile`
- `id`
- `display_name`
- `headline`
- `location`
- `timezone`
- `professional_summary`
- `created_at`
- `updated_at`

### `profile_facts`
- `id`
- `profile_id`
- `fact_type`
- `fact_key`
- `fact_value`
- `source_type`
- `source_file_id`
- `source_file_version`
- `source_location`
- `confidence`
- `verification_status`
- `confirmed_at`
- `updated_at`

### `skills`
- `id`
- `profile_id`
- `name`
- `category`
- `proficiency`
- `experience_duration`
- `verification_status`
- `evidence_refs`

### `services`
- `id`
- `profile_id`
- `name`
- `description`
- `target_customer`
- `deliverables`
- `pricing_model`
- `minimum_budget`
- `preferred_budget`
- `availability`
- `status`

### `tracks`
- `id`
- `profile_id`
- `type`
- `name`
- `goal`
- `preferences_json`
- `search_strategy_json`
- `scoring_weights_json`
- `is_active`
- `created_at`
- `updated_at`

### `evidence_files`
- `id`
- `profile_id`
- `provider`
- `provider_file_id`
- `provider_version`
- `folder_id`
- `filename`
- `mime_type`
- `file_size`
- `document_type`
- `checksum`
- `indexed_at`
- `last_seen_at`

### `evidence_items`
- `id`
- `evidence_file_id`
- `item_type`
- `content`
- `source_location`
- `confidence`
- `verification_status`
- `related_skill_ids`

### `companies`
- `id`
- `name`
- `domain`
- `industry`
- `location`
- `summary`
- `source_refs`
- `last_verified_at`

### `contacts`
- `id`
- `company_id`
- `name`
- `role`
- `public_contact_channel`
- `source_url`
- `verification_status`
- `last_verified_at`

Only store personal contact information that is publicly available, relevant and lawfully obtained. Do not guess email addresses.

### `opportunities`
- `id`
- `track_id`
- `type`
- `title`
- `organization_name`
- `company_id`
- `description`
- `source_name`
- `source_url`
- `external_id`
- `location`
- `work_arrangement`
- `compensation_min`
- `compensation_max`
- `currency`
- `budget_status`
- `published_at`
- `deadline_at`
- `first_seen_at`
- `last_verified_at`
- `availability_status`
- `classification`
- `fit_score`
- `priority`
- `score_breakdown_json`
- `requirements_json`
- `evidence_refs_json`
- `recommended_action`
- `pipeline_stage`
- `created_at`
- `updated_at`

### `opportunity_signals`
- `id`
- `opportunity_id`
- `signal_type`
- `summary`
- `source_url`
- `observed_at`
- `confidence`
- `is_direct_request`

### `generated_documents`
- `id`
- `opportunity_id`
- `document_type`
- `box_file_id`
- `box_file_version`
- `filename`
- `status`
- `profile_fact_refs`
- `evidence_refs`
- `created_at`
- `approved_at`

### `activities`
- `id`
- `opportunity_id`
- `activity_type`
- `description`
- `actor`
- `occurred_at`
- `source`
- `metadata_json`

### `followups`
- `id`
- `opportunity_id`
- `due_at`
- `reason`
- `status`
- `reminder_type`
- `created_at`

### `approval_requests`
- `id`
- `opportunity_id`
- `action_type`
- `payload_json`
- `status`
- `requested_at`
- `decided_at`
- `decision_notes`

### `agent_runs`
- `id`
- `trigger_type`
- `track_ids`
- `status`
- `plan_json`
- `current_step`
- `started_at`
- `finished_at`
- `error_summary`
- `usage_json`

### `agent_run_events`
- `id`
- `agent_run_id`
- `event_type`
- `tool_name`
- `input_summary`
- `output_summary`
- `status`
- `duration_ms`
- `created_at`

### `integration_connections`
- `id`
- `provider`
- `status`
- `connector_name`
- `last_checked_at`
- `last_error`
- `metadata_json`

Store provider connection status, not provider secrets.

## 16.2 Data lifecycle

- Keep original files in Box.
- Keep the local text index and extracted profile facts on the durable Sprite disk.
- Allow the user to remove local indexed content and stop future indexing.
- Do not claim that the app can delete files from Box through the Fly Box connector.
- Preserve application and outreach history for the user's own tracking.
- Provide export of the local opportunity and activity history.
- Make it clear when a generated document is a draft and when it was approved or sent.

---

# 17. Security, privacy and trust

## 17.1 Secrets

- Box and Tavily credentials remain in their Fly connector gateways.
- Never put connector credentials in browser code, prompts, logs or Box documents.
- Never return `gateway_base_url` plus authorization data to the browser.
- Use server-side provider adapters only.
- If the model provider requires a key and no suitable connector is available, keep it in server-side Sprite configuration and never expose it to the client.

## 17.2 Access control

- Restrict Box and Tavily connector access to the Prospect Radar Sprite.
- Disable broad access for all Sprites.
- Use an application login for a public demo URL.
- Use secure sessions and a strong demo password.
- Rate-limit login and agent-trigger endpoints.
- Protect file download and document-generation routes.
- Keep internal administration and maintenance endpoints private.

## 17.3 User consent

Require explicit consent to:
- Connect Box.
- Read the chosen Box workspace.
- Index selected documents.
- Create folders.
- Upload generated files.
- Connect any optional external account.
- Send a message or submit an application.
- Enable recurring discovery.
- Enable any narrow outbound automation.

## 17.4 External action safety

Default behaviour:
- Discover automatically.
- Research automatically.
- Score automatically.
- Draft automatically.
- Save drafts to Box automatically after the user has enabled document generation.
- Require user approval before sending or submitting.
- Record the actual outcome only after confirmation.

A generated message is not a sent message. A generated application packet is not an application. An uploaded proposal is not a submitted bid.

## 17.5 Privacy and data minimization

- Only ingest selected Box folders or files.
- Do not index unrelated personal files.
- Keep temporary downloaded files isolated and remove them when processing ends.
- Do not collect sensitive personal information about prospects.
- Prefer official business contact channels over guessed personal addresses.
- Respect source restrictions and applicable privacy rules.
- Provide an export and local-index removal path.

---

# 18. Non-functional requirements

## Reliability
- Discovery runs must be resumable.
- A failed source must not invalidate unrelated successful results.
- Repeated runs must be idempotent.
- Generated documents must not be uploaded twice due to a retry without a deliberate versioning decision.
- Preserve activity and run logs after process restart.

## Performance
- Dashboard data should load from local storage without invoking the model.
- Profile facts and opportunity records should be indexed.
- Extract only shortlisted pages in depth.
- Run expensive research only on high-value cases.
- Process documents asynchronously for larger files.
- Show progress for long-running agent tasks.

## Accuracy
- Every externally sourced opportunity must have a source URL.
- Published dates and last-verified dates must be separate.
- Fit scores must be explainable.
- Unknown information must remain unknown.
- Do not fabricate compensation, budget, contacts or deadlines.
- Do not invent user achievements.

## Observability
- Log agent steps and tool usage.
- Capture tool errors and retries.
- Track search credits.
- Track discovery run duration.
- Track document extraction and upload status.
- Make it easy to show the judge exactly what ran on the Sprite.

## Accessibility
- Keyboard-accessible controls.
- Clear focus states.
- Proper contrast.
- Responsive layouts.
- Labels for all status indicators and controls.

---

# 19. Acceptance criteria

The project is not complete merely because the dashboard renders. The following end-to-end outcomes must work.

## 19.1 Profile and evidence
- A user can describe their profession and goals in natural language.
- The agent can propose structured profile information.
- The user can approve, correct or reject extracted facts.
- Multiple opportunity tracks can be active simultaneously.
- The profile can be rebuilt from selected Box documents without overwriting user-confirmed facts.

## 19.2 Box
- The application discovers and calls the connected Box connector from the Sprite.
- The user can select a workspace folder.
- The agent can list and read real Box files.
- The agent can extract text and evidence from supported documents.
- Extracted facts retain Box file and version references.
- The app can create the approved workspace structure.
- Generated documents are uploaded to the correct folders.
- Generated files can be retrieved in a later session.
- The app does not offer unsupported deletion or sharing actions.

## 19.3 Discovery
- Tavily is called through its Sprites connector.
- Searches are built from the user's active tracks.
- Results are normalized and deduplicated.
- Every result has a source reference.
- The app distinguishes direct opportunities from potential prospects.
- Source freshness and published dates are tracked independently.
- Search usage is recorded and budgeted.

## 19.4 Qualification
- Each opportunity has a track-specific fit score.
- Mandatory requirements are separated from preferred requirements.
- The reason for the score is visible.
- Missing evidence and uncertainty are visible.
- The user can correct the fit assessment.

## 19.5 Preparation
- The agent can generate a tailored resume and cover letter for a job.
- The agent can generate a specific outreach draft for a potential client.
- The agent can generate a project proposal draft from an RFP or project description.
- Each draft uses relevant Box evidence.
- Each draft is saved to Box.
- No unsupported claims are inserted.

## 19.6 Follow-through
- Career, client and project pipelines use distinct stages.
- The activity timeline records discovery, preparation, approval and confirmed actions.
- Follow-up reminders are created and displayed.
- The app clearly distinguishes draft, approved, sent and submitted states.
- Outcome learning uses only confirmed outcomes.

## 19.7 Fly.io
- The application is running on a Fly.io Sprite.
- The Sprite uses a durable disk.
- The user interface is served by a registered Sprite HTTP service.
- The public demo endpoint has application-level authentication.
- Box and Tavily are accessed through Sprites connectors.
- Connector credentials never enter the Sprite.
- At least one scheduled automation wakes the Sprite and runs a real discovery command.
- Agent run logs demonstrate persistent state across sleep and wake.
- The app can recover from a process restart.

---

# 20. Implementation plan

This is the complete intended product. The phases define a dependable build sequence; they are not a reason to remove later capabilities from the product vision.

## Phase 1 — Fly foundation and working application

Deliver:
- Create a Sprites 2 Sprite with a durable disk.
- Set up the Next.js application and persistent SQLite database.
- Register the HTTP service.
- Configure application authentication for the demo.
- Add application logging and health checks.
- Add environment and connector status checks.
- Verify sleep, wake and process restart behaviour.

Acceptance:
- The actual application runs from the Sprite and is accessible through its service URL.
- The local database survives sleep and restart.
- The app has a working login.
- Health and integration states are visible.

## Phase 2 — Box-first evidence workspace

Deliver:
- Connect Box through the Sprites connector.
- Restrict connector access to the intended Sprite.
- Add selected workspace folder setup.
- Implement file listing, metadata, download and upload wrappers.
- Implement PDF, DOCX, PPTX, XLSX, Markdown and TXT extraction.
- Add evidence classification and profile fact extraction.
- Add user confirmation of extracted facts.
- Add the recommended folder structure.
- Add local indexing and Box provenance references.

Acceptance:
- Real documents in Box populate a profile and evidence library.
- The user can correct extracted facts.
- Original documents remain untouched.
- The selected Box workspace can be searched and generated documents can be uploaded.

## Phase 3 — Multi-track profile and preference engine

Deliver:
- Shared profile model.
- Career, Client Acquisition, Project Discovery and Growth track setup.
- Multiple active tracks.
- Track-specific preferences and exclusions.
- User-defined ICP for client acquisition.
- Search preferences and run frequency settings.
- Autonomy level and approval defaults.

Acceptance:
- One user can pursue employment, clients and projects concurrently.
- Each track has an appropriate search strategy.
- The agent does not confuse service preferences with job preferences.

## Phase 4 — Public discovery engine

Deliver:
- Tavily connector client.
- Query generation per track.
- Public-page extraction.
- Source normalization.
- Opportunity schema and classification.
- Deduplication.
- Freshness and deadline tracking.
- Search credit budget.
- Discovery run history and progress reporting.

Acceptance:
- A real radar run retrieves and stores relevant public sources.
- Duplicate listings are updated, not duplicated.
- Potential clients are not mislabeled as direct requests.
- Search sources and credit usage are visible.

## Phase 5 — Qualification and evidence matching

Deliver:
- Track-specific evaluation.
- Hard requirement detection.
- Score breakdown.
- Evidence retrieval from Box.
- Prospect signal analysis.
- Project scope and deadline analysis.
- Priority classification.
- Recommended next actions.

Acceptance:
- The agent can explain why a role, prospect and project were selected.
- It can show the evidence behind the decision.
- It can identify missing information and hard eligibility problems.

## Phase 6 — Preparation studio

Deliver:
- Resume tailoring.
- Cover-letter generation.
- Application-answer drafts.
- Company research briefs.
- Personalized outreach.
- Project proposal and estimate drafts.
- Document templates and export formats.
- Box upload and version tracking.
- User review and editing.

Acceptance:
- At least one real example of each document type can be generated using the correct source files and saved to Box.
- No draft contains fabricated profile claims.
- The saved documents are connected to their opportunity records.

## Phase 7 — Pipelines and relationship management

Deliver:
- Career pipeline.
- Client acquisition pipeline.
- Project pipeline.
- Contact and company records.
- Activity timeline.
- Follow-up reminders.
- Approval center.
- Outcome recording and user feedback.

Acceptance:
- A user can take a discovered record through its full pipeline.
- The app records the next action.
- A draft cannot accidentally appear as a sent message or submitted application.

## Phase 8 — Persistent agent and Fly Automations

Deliver:
- Natural-language agent interface.
- Structured planning and tool loop.
- Persistent run state.
- Daily or weekday radar automation.
- Follow-up preparation automation.
- Weekly performance summary.
- Run logs and recovery handling.
- Credit and runtime guardrails.

Acceptance:
- A Fly automation wakes the Sprite, executes the actual radar script and records results.
- The Sprite can return to sleep.
- A later request resumes the existing user profile and opportunity state.
- A failed run can be inspected and resumed.

## Phase 9 — Analytics, polish and demo hardening

Deliver:
- Opportunity source performance.
- Career response and interview tracking.
- Prospect reply and meeting tracking.
- Project proposal outcomes.
- Evidence and portfolio usage analytics.
- Responsive and accessible interface.
- Loading, error and empty states.
- Seeded demo data clearly identified as demo data.
- End-to-end tests and final smoke checks.
- Security review of all connector operations and approval gates.

Acceptance:
- The demo uses live Box and Tavily connector calls.
- The agent completes the full cross-track scenario.
- Logs prove that the work ran on the Sprite.
- The submission demo is reproducible and does not rely on hidden or disconnected mock features.

---

# 21. Recommended hackathon demonstration scenario

The judge should see a coherent story, not a random collection of features.

Use one sample user profile with more than one professional goal. A software developer is a strong demonstration persona because the profile naturally supports employment, consulting and project work, but the product must visibly show that the same system supports other professions.

## Sample Box workspace

Prepare these real files in a Box test account:

- `Master-Resume.pdf`
- `Professional-Profile.docx`
- `Frontend-Engineering-Case-Study.docx`
- `SaaS-Website-Project.pdf`
- `Client-Testimonial.pdf`
- `Service-Offer-and-Pricing.docx`
- `Skills-and-Certifications.pdf`

Use clearly fictional demo details, or the builder's own information with permission. Do not present fabricated information as a real person's credentials.

## Demo instructions to the agent

> I am looking for remote frontend or full-stack roles. I also offer SaaS website development to companies. Find suitable jobs, research potential companies that may need this service, and look for relevant short-term projects. Use my Box documents to understand my experience. Show me the strongest matches and prepare the best application or pitch, but do not send anything without my approval.

## What the system should demonstrate

1. The agent reads selected files from the connected Box workspace.
2. It extracts profile facts and evidence, then lets the user confirm them.
3. It activates three tracks simultaneously.
4. It uses Tavily through the Fly connector to search current public sources.
5. It identifies at least one job listing, one evidence-backed business prospect and one project opportunity.
6. It shows the source and reason behind each result.
7. It retrieves different Box evidence for the job and the client prospect.
8. It generates a tailored application packet for the job.
9. It generates a personalized service pitch or proposal for the prospect.
10. It uploads both generated documents into the correct Box folders.
11. It creates pipeline records and next actions.
12. It shows the Fly automation and agent run log proving that the Sprite executed the discovery work.

The exact number and type of live opportunities will depend on current public results. Do not hardcode a false live opportunity just to make the demo look full. A clearly labelled fixture may be used to show an empty-state or test interaction, but the core discovery proof should come from actual connector results.

---

# 22. Hack-mas rules and Box partner strategy

## 22.1 Official requirements confirmed on the Hack-mas page

The official Fly.io Hack-mas page states:

- The event runs from Saturday, 26 December 2026 through Friday, 1 January 2027.
- The project must be built during Hack-mas.
- The submission must be an agent that runs on Fly.io Sprites.
- It must use at least one Sprites connector.
- The submission must include a code link, a demo and a short description.
- Participants must share the agent on X, Bluesky, LinkedIn or Reddit and tag `@flydotio`.
- The official page says video demos earn bonus points for sharing, but do not directly affect the score.
- The Box partner prize listed on the page is $1,500.

Official page:
https://fly.io/hackmas/

The page also lists a $2,500 grand prize, a $1,500 second-place prize and other partner prizes.

## 22.2 Important qualification about the Box challenge

The public Hack-mas page currently lists Box as a partner and displays the $1,500 Box partner prize. It says a new partner and challenge will be introduced each day, beginning 26 December. The page retrieved for this specification does **not** publish a separate detailed Box judging rubric or a Box-specific challenge brief.

Therefore, this specification does not invent Box judging criteria. It is designed to align strongly with the documented Box connector and partner opportunity: Box is central to the agent's professional knowledge, evidence, document-generation and retrieval workflow. Re-check the Hack-mas page and any daily Box announcement when it is published.

## 22.3 How Prospect Radar fits the Box partner category

The strongest Box story is:

**Prospect Radar turns Box into a person's professional evidence and opportunity workspace.**

The Box connector is used in the core workflow:
- Read the user's professional documents.
- Build a fact-checked profile.
- Retrieve the right evidence for each opportunity.
- Generate tailored professional documents.
- Save new versions and deliverables to the user's Box account.
- Retrieve the same material across later agent sessions.

This is a natural and meaningful use of Box because the agent's recommendations and generated work depend on the documents held there.

Do not describe Box as merely “cloud storage used by the app.” Describe it as the agent's persistent professional knowledge and evidence library.

## 22.4 Submission checklist

Before submitting:

- [ ] The agent runs on a real Fly.io Sprite.
- [ ] The app's main user experience runs from the Sprite.
- [ ] The Sprite has a durable filesystem.
- [ ] At least one Sprites connector is used in real operations.
- [ ] The Box connector is connected and actively used.
- [ ] The Tavily connector is connected and actively used for web discovery.
- [ ] The connector grants are limited to the intended Sprite.
- [ ] The source repository is public or accessible to the judges.
- [ ] The demo link works without the builder's personal Fly login.
- [ ] The demo has application-level authentication if the service is public.
- [ ] The demo video shows actual Box reads and uploads.
- [ ] The video shows an actual discovery run on the Sprite.
- [ ] The public social post includes a short demo and tags `@flydotio`.
- [ ] The submission includes the code link, demo and short product description.
- [ ] The project was built during the official event window.
- [ ] The final submission is made before the published deadline.

Suggested short submission description:

> Prospect Radar is a personal opportunity-acquisition agent running on Fly.io Sprites. It learns a person's skills, experience and services from their Box workspace, discovers relevant jobs, client prospects and paid projects through public web research, matches opportunities to verified evidence, prepares tailored applications and proposals, and tracks the pursuit through persistent agent memory and scheduled radar runs.

---

# 23. Three-minute submission video script

**Target runtime: 3:00 exactly.**  
The video should show the product working. Avoid spending too much time on slides, architecture diagrams or generic narration. The strongest proof is the live flow from Box evidence to opportunity discovery to tailored documents, with the agent visibly running on a Fly.io Sprite.

| Time | Narration | What should be shown |
|---|---|---|
| 0:00–0:15 | “People do not always struggle because they lack skills. They struggle because finding work is scattered across job boards, marketplaces, company websites, emails and spreadsheets. Prospect Radar turns that scattered process into one personal opportunity agent.” | Start on the Prospect Radar dashboard. Show the product name and a concise view of active tracks. |
| 0:15–0:30 | “It is not just a job-search tool. A developer can find jobs and clients. A designer can find businesses that may need their services. A photographer, consultant or skilled professional can use the same system to find relevant work.” | Show Career, Client Acquisition and Project Discovery active at the same time. Quickly switch between the tracks. |
| 0:30–0:50 | “Prospect Radar runs on a Fly.io Sprite. Its agent has persistent storage and scheduled runs. Box and Tavily are connected through Sprites connectors, so their credentials stay in the connector gateway instead of being placed inside the Sprite.” | Show the Fly dashboard with the running Sprite. Show the connected Box and Tavily connector status and the Sprite's restricted access policy. Do not show secrets. |
| 0:50–1:10 | “Box is the agent's professional evidence library. Prospect Radar reads the user's resume, case studies, portfolio and service documents, extracts facts and evidence, and keeps the source files linked to the profile.” | Show the real Box workspace. Open the selected documents. Return to Prospect Radar and show extracted skills, project evidence and user-confirmed profile facts. |
| 1:10–1:35 | “Now the user gives one instruction: find remote engineering roles, businesses that may need SaaS website development, and relevant short-term projects. The agent runs all three tracks together.” | Enter the natural-language instruction. Show the agent plan, then show actual Tavily search/extraction activity and the discovered results appearing in the Radar. |
| 1:35–1:55 | “The agent does more than collect links. It separates direct opportunities from potential prospects, checks the evidence, identifies missing requirements and explains why each result matches the user.” | Open one job, one prospect and one project. Show their source links, fit breakdowns, evidence and uncertainty labels. |
| 1:55–2:20 | “For each opportunity, Prospect Radar selects relevant proof from Box. It prepares a tailored application for the job and a specific service pitch for the prospect, using different evidence for each.” | Open the job's evidence panel and tailored resume/cover letter. Then open the prospect's case-study selection and personalized pitch. Show the source files used. |
| 2:20–2:40 | “The documents are saved back to Box, not left in a temporary chat. Each opportunity has its own pipeline, activity history and next action. Nothing is marked as sent or submitted until the user confirms it.” | Show the new files in the Box folders. Show the Career and Client pipelines, approval center and follow-up reminders. |
| 2:40–2:55 | “And because it lives on a Sprite, the agent can wake on a schedule, run the next radar scan and preserve its memory when it goes back to sleep.” | Show the Fly automation configuration and a completed run log. Show the agent's saved profile and opportunity state after the run. |
| 2:55–3:00 | “Prospect Radar. Know what you can offer. Find where it matters. Turn opportunities into work.” | End on the clean product dashboard and the Prospect Radar logo/name. |

## Video production guidance

- Use a real Box test account with actual documents.
- Show the Box connector doing real reads and uploads.
- Show the Tavily connector being called from the Sprite.
- Show the actual Sprite in the Fly dashboard.
- Show at least one scheduled automation.
- Show a real source URL on each discovered opportunity.
- Show that potential prospects are not presented as confirmed buyers.
- Show document provenance: which Box evidence was used.
- Do not show API keys, tokens, private files unrelated to the demo or personal email addresses.
- Do not use a fake live result without labelling it as demo data.
- Record a clean, uninterrupted primary flow. Use short cuts only where waiting for a page extraction or upload would waste time.
- Keep narration clear and natural. The product should be understandable without the viewer needing to read tiny UI text.

---

# 24. Final product direction

Prospect Radar should be built as a **personal opportunity-acquisition agent**, not a job board, freelance marketplace, sales CRM or general-purpose chatbot.

Its strongest product story is:

- It understands a person's professional capabilities and services.
- It lets that person pursue several opportunity types at once.
- It uses Box as the source of professional evidence and as the destination for generated work.
- It uses Tavily to discover and research public opportunities.
- It qualifies opportunities using transparent, evidence-backed reasoning.
- It creates tailored applications, pitches and project proposals.
- It tracks each pursuit with the correct workflow.
- It runs persistently and on a schedule through Fly.io Sprites.
- It keeps consequential external actions under user control.

The experience should make one thing immediately obvious to a judge:

**Prospect Radar is not simply answering questions about someone's career. It is actively operating a persistent system that helps that person discover, prepare for and pursue opportunities across the professional market.**

---

# 25. Research sources

## Hackathon and Fly.io

1. Fly.io Hack-mas official page — https://fly.io/hackmas/
2. Sprites overview — https://docs.fly.io/sprites
3. Sprites 2 connector guide — https://docs.fly.io/sprites/sprites-2/connectors
4. Sprites per-service URLs — https://docs.fly.io/sprites/concepts/services
5. Sprites 2 durable and ephemeral disks — https://docs.fly.io/sprites/sprites-2/disks
6. Sprites 2 automations — https://docs.fly.io/sprites/sprites-2/automations
7. Fly.io agent ecosystem / Box connector — https://fly.io/sprites/ecosystem/
8. Fly.io changelog: Box connector — https://fly.io/changelog/more-sprites-connectors-nebius-box-and-nscale/

## Box

9. Box file resources — https://developer.box.com/reference/files-resources
10. Box download file guide — https://developer.box.com/guides/downloads/file
11. Box platform changelog — https://developer.box.com/changelog/2026

## Job-search platforms

12. Simplify — https://simplify.jobs/
13. Simplify Copilot — https://simplify.jobs/copilot
14. Simplify application guide — https://help.simplify.jobs/en/articles/8197013-the-complete-guide-to-simplify
15. Teal job tracker — https://www.tealhq.com/tools/job-tracker
16. Teal how it works — https://www.tealhq.com/how-it-works
17. Huntr job tracker — https://huntr.co/product/job-tracker

## Prospecting, freelance and CRM platforms

18. Apollo prospecting — https://www.apollo.io/product/prospect-and-enrich
19. Apollo buying intent — https://knowledge.apollo.io/hc/en-us/articles/8135721478925-Use-Buying-Intent-to-Prioritize-Prospects
20. Apollo sequences — https://knowledge.apollo.io/hc/en-us/articles/4409237165837-Sequences-Overview
21. Upwork job search — https://support.upwork.com/hc/en-us/articles/211063078-How-to-search-for-jobs-on-Upwork
22. Upwork proposal process — https://support.upwork.com/hc/en-us/articles/211062998-How-to-submit-a-proposal-on-Upwork
23. Contra overview — https://help.contra.com/en/articles/9322235-contra-overview
24. Contra independent workflow — https://contra.com/how-it-works/independents
25. Bonsai freelancer software — https://www.hellobonsai.com/software/freelancing
26. Bonsai CRM — https://www.hellobonsai.com/crm

## Research provider

27. Tavily pricing — https://www.tavily.com/pricing

---

**End of specification.**
