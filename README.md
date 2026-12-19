# WarmRoute AI

WarmRoute coordinates winter relief stock, shelter demand, and volunteer deliveries. The allocation planner is deterministic, greedy, and explainable; it is not machine learning or a global optimizer. Accounts use signed JWT access tokens and four roles: admin, supplier, requester, and volunteer.

## Architecture

```text
React + Vite + Leaflet → HTTP API → shared service → pure allocation core
                                  ↘ local in-memory store
                                  ↘ Lambda → DynamoDB conditional writes
```

`frontend/src/components` contains the workspaces, inventory ledger, reserve controls, delivery cards, and Leaflet map. `backend/core.mjs` holds the business rules, `service.mjs` validates and changes state, `index.mjs` adapts API Gateway events and persistence, and `local.mjs` exposes the same handler over native Node HTTP.

## Allocation and inventory

Requests sort Critical, High, Normal and then oldest first; each request is considered until no further feasible offer can be made before moving to the next request. The planner checks free stock across all supply centers first for every urgency. High and Normal requests can use free stock only. A Critical offer can include protected stock only after all network-wide free stock is consumed, using any remaining reserve for that request. The planner models stock and volunteer availability in temporary maps, and offers quantities without reserving inventory. Eligible volunteers must be available, have enough capacity, and be within their service radius of both locations. Selection prefers highest carrying capacity, then the shortest volunteer→pickup→shelter straight-line distance. Each volunteer receives at most one offer per planning run.

The reserve percentage is based on stock originally registered in a session. High and Normal pending demand reduces the reserve target so needed stock is not protected. A Critical request uses network-wide free stock before reserve; when no free stock remains, it may draw only the shortfall from protected stock. The target is distributed in supply record order and can be released by setting the percentage to zero. Free stock is on hand minus reserved and protected stock.

Accept reserves supply and request quantities. Pickup deducts physical on-hand stock and moves request quantity into transit. Delivery moves transit to delivered and releases the volunteer. Cancellation releases reservations only before pickup. Picked-up stock is never automatically returned. Supply and request invariants are checked before every saved mutation.

Local state uses optimistic version checks. DynamoDB writes include a condition on the version read, incrementing it on success; competing mutations return HTTP 409. The browser also sends unique action IDs for lifecycle actions. Sessions are bounded by record counts and serialized state size.

## API

| Method | Path                             | Purpose                                                                 |
| ------ | -------------------------------- | ----------------------------------------------------------------------- |
| GET    | `/health`                        | Health check; returns `{ "ok": true }`                                  |
| POST   | `/auth/signup`, `/auth/signin`   | Create a role account or receive an access token                        |
| POST   | `/session`                       | Create `empty`, `shortage`, or `surplus` demo session; returns HTTP 201 |
| GET    | `/dashboard`                     | Read session state and summary                                          |
| POST   | `/supplies`                      | Add collection point and stock                                          |
| POST   | `/requests`                      | Add shelter demand                                                      |
| POST   | `/requests/increase`             | Increase a request and optionally change urgency                        |
| POST   | `/volunteers`                    | Register volunteer                                                      |
| POST   | `/reserve`                       | Set reserve from 0–30%                                                  |
| POST   | `/plan`                          | Rebuild uncommitted offers                                              |
| POST   | `/route`                         | Fetch schematic (or optional road) route points for a delivery/offer    |
| POST   | `/accept`                        | Accept offer and reserve stock for the selected eligible volunteer      |
| POST   | `/pickup`, `/deliver`, `/cancel` | Advance or cancel a delivery before pickup                              |

All routes also accept the `/api` prefix. `POST /auth/signup` creates supplier, requester, or volunteer accounts; `POST /auth/signin` returns an eight-hour JWT. Admin accounts are provisioned from backend-only `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables and cannot be created through public signup. Admins manage all workspaces and allocations; suppliers register stock; requesters manage blanket requests; volunteers accept offers and update delivery progress. Business routes require a bearer token; role permissions are enforced by the API. Data routes also require `x-session-id`. Signed-in users join the shared `warmroute-network` when they start a blank session. Lifecycle requests include the delivery's `volunteerId` and a unique `actionId`. Invalid tokens or expired sessions return 401, unauthorized role actions return 403, and invalid transitions return 409.

## Run locally (Windows PowerShell)

Requires Node.js 22+ and npm.

```powershell
npm install
npm install --prefix backend
npm install --prefix frontend
npm test
npm run smoke:local --prefix backend
npm run dev
```

Vite is served at `http://localhost:5173`; the API listens at `http://localhost:3000` by default. Copy `backend/.env.example` to `backend/.env` and set a private `JWT_SECRET` (at least 32 characters), `ADMIN_EMAIL`, and `ADMIN_PASSWORD` (at least 10 characters). Set `TABLE_NAME=WarmRouteSessions` and `AWS_REGION` after creating the DynamoDB table to persist accounts and shared app data across API restarts. Without `TABLE_NAME`, local accounts and app data stay in memory and are lost when the backend stops. If port 3000 is occupied, set `$env:PORT=3001` before starting the backend and set `VITE_API_BASE_URL=http://localhost:3001` in `frontend/.env.local`. Use a separate terminal for each server. Admins can load the shortage and surplus demo sessions. Select map points to fill coordinate fields. Add supply, requests, and volunteers, generate offers, then accept, pick up, and deliver them. Requesters can increase demand without changing the quantities already in transit.

## Tests

`npm test` runs the backend suite for shortage allocation, competing volunteers, inventory invariants, lifecycle transitions, cancellation, reserve preservation/release, Critical reserve usage, increased demand during transit, expiration, and session isolation. `npm run test:stress` plans 100 supply centers, 100 shelters, and 100 volunteers through the pure planner; the API's per-session record limit remains 30. `npm run smoke:local --prefix backend` starts an ephemeral local API and runs the HTTP acceptance flow. To test a deployed API, run `node backend/cloud-smoke.mjs https://YOUR-INVOKE-URL`. Map colors, attribution, and dashed schematic routes are implemented in `frontend/src/components/MapView.jsx`.

## Deploy AWS resources from scratch

The SAM template at `template.yaml` creates the persistent DynamoDB table, Node.js 22 Lambda, least-privilege table access, HTTP API Gateway, and CloudWatch logging. It retains the data table if the stack is deleted. The repository does not create AWS resources by itself; deployment requires an AWS account and local AWS credentials.

1. Install the AWS CLI and AWS SAM CLI, then configure credentials in your own terminal with `aws configure` (never paste access keys into this repository or chat). Pick one AWS region and use it consistently. Set a billing alert in AWS Budgets.
2. From the project root, run `sam build`, then `sam deploy --guided`. Choose a stack name such as `warmroute-prod`, select the region, and provide `JwtSecret` (random, at least 32 characters), `AdminEmail`, and `AdminPassword` (at least 10 characters). Leave `AllowedOrigin` as `*` only for initial setup. When asked whether to save arguments to a config file, answer **No** so the secrets are not saved into `samconfig.toml`. Confirm the deployment. SAM packages the backend and its dependencies and creates DynamoDB, Lambda, API Gateway, and the Lambda IAM role.
3. In the CloudFormation stack Outputs, copy `ApiUrl`. Check the Lambda log group in CloudWatch if `/health` does not return `{ "ok": true }`.
4. Push this repository to the configured GitHub repository. In AWS Amplify Hosting, create a new app from that GitHub repository and select the branch you pushed. Set app root to `frontend`, build command to `npm run build`, and output directory to `dist`. Add Amplify environment variable `VITE_API_BASE_URL` with the `ApiUrl` value, then deploy.
5. Copy the Amplify HTTPS site origin (scheme and hostname only). Update the CloudFormation stack parameter `AllowedOrigin` to that exact origin. This restricts browser access to the deployed site. Redeploy the stack and the Amplify branch if needed.
6. Test admin sign-in, supplier/requester/volunteer signup, role-restricted workspaces, and one end-to-end supply → request → delivery flow. Shared accounts and coordination data persist in DynamoDB; demo fixtures are temporary. Enable DynamoDB point-in-time recovery if you want an additional restore option.

Road navigation through Amazon Location is not connected. The current map uses schematic routes; Amazon Location is optional follow-up work and requires separate permissions and integration.

Do not put AWS credentials or `JWT_SECRET` in the frontend or source control. This deployment creates billable resources; review account costs and permissions before creating them. No AWS resources have been created by this implementation.

Build the frontend with `npm run build --prefix frontend`, then connect the repository to Amplify Hosting using `frontend` as the app root and build command `npm run build`, artifact directory `dist`. Configure `VITE_API_BASE_URL` as the API Gateway URL in Amplify before building. Restrict API CORS to the production domain. Deploy manually only after reviewing AWS costs and permissions.

## Limitations

Maps use OpenStreetMap tiles and schematic dashed straight-line routes with an assumed 25 km/h time estimate; this is not road navigation. Amazon Location Routes V2 is not integrated. Local users and sessions are process memory and are lost when the API restarts; deployed DynamoDB stores both. Configure a strong private JWT secret and rotate it carefully because rotation signs out all users. Production use also requires email verification, password reset, stronger audit/idempotency behavior, operational monitoring, and a security review. Amazon Cognito is not configured in this project; authentication uses backend-issued JWTs.
