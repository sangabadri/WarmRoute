# WarmRoute AI

WarmRoute coordinates winter relief stock, shelter demand, and volunteer deliveries. The allocation planner is deterministic, greedy, and explainable; it is not machine learning or a global optimizer. All demo data is synthetic, and the session ID provides isolation rather than production authentication.

## Architecture

```text
React + Vite + Leaflet → HTTP API → shared service → pure allocation core
                                  ↘ local in-memory store
                                  ↘ Lambda → DynamoDB conditional writes
```

`frontend/src/components` contains the workspaces, inventory ledger, reserve controls, delivery cards, and Leaflet map. `backend/core.mjs` holds the business rules, `service.mjs` validates and changes state, `index.mjs` adapts API Gateway events and persistence, and `local.mjs` exposes the same handler over native Node HTTP.

## Allocation and inventory

Requests sort Critical, High, Normal and then oldest first. The planner estimates pending demand, models stock and volunteer availability in temporary maps, and offers quantities without reserving inventory. Eligible volunteers must be available, have enough capacity, and be within their service radius of both locations. Selection prefers highest carrying capacity, then the shortest volunteer→pickup→shelter straight-line distance. Each volunteer receives at most one offer per planning run.

The reserve percentage is based on stock originally registered in a session. High and Normal pending demand reduces the reserve target so needed stock is not protected; Critical requests may use the reserve. When a Critical offer is accepted, the backend reserves free stock first and then draws only the shortfall from protected stock. The target is distributed in supply record order and can be released by setting the percentage to zero. Free stock is on hand minus reserved and protected stock.

Accept reserves supply and request quantities. Pickup deducts physical on-hand stock and moves request quantity into transit. Delivery moves transit to delivered and releases the volunteer. Cancellation releases reservations only before pickup. Picked-up stock is never automatically returned. Supply and request invariants are checked before every saved mutation.

Local state uses optimistic version checks. DynamoDB writes include a condition on the version read, incrementing it on success; competing mutations return HTTP 409. The browser also sends unique action IDs for lifecycle actions. Sessions are bounded by record counts and serialized state size.

## API

| Method | Path                             | Purpose                                                                 |
| ------ | -------------------------------- | ----------------------------------------------------------------------- |
| Method | Path                             | Purpose                                                                 |
| ---    | ---                              | ---                                                                     |
| GET    | `/health`                        | Health check; returns `{ "ok": true }`                                  |
| POST   | `/session`                       | Create `empty`, `shortage`, or `surplus` demo session; returns HTTP 201 |
| GET    | `/dashboard`                     | Read session state and summary                                          |
| POST   | `/supplies`                      | Add collection point and stock                                          |
| POST   | `/requests`                      | Add shelter demand                                                      |
| POST   | `/requests/increase`             | Increase a request and optionally change urgency                        |
| POST   | `/volunteers`                    | Register volunteer                                                      |
| POST   | `/reserve`                       | Set reserve from 0–30%                                                  |
| POST   | `/plan`                          | Rebuild uncommitted offers                                              |
| POST   | `/accept`                        | Accept offer and reserve stock for the selected eligible volunteer      |
| POST   | `/pickup`, `/deliver`, `/cancel` | Advance or cancel a delivery before pickup                              |

All routes also accept the `/api` prefix. Except `/health` and `/session`, requests require `x-session-id`. Lifecycle requests include the delivery's `volunteerId` and a unique `actionId`. Invalid or expired sessions return 401, invalid transitions return 409, and a volunteer who is ineligible for an offer returns 403.

Mutations require `x-session-id`. Invalid sessions return 401; conflicts return 409.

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

Vite is served at `http://localhost:5173`; the API listens at `http://localhost:3000` by default. If port 3000 is occupied, set `$env:PORT=3001` before starting the backend and set `VITE_API_BASE_URL=http://localhost:3001` in `frontend/.env.local`. Use a separate terminal for each server. The UI has buttons for the shortage and surplus demo sessions; each creates fresh synthetic data. Select map points to fill coordinate fields. Add supply, requests, and volunteers, generate offers, then accept, pick up, and deliver them. Requesters can increase demand without changing the quantities already in transit.

## Tests

`npm test` runs the backend suite for shortage allocation, competing volunteers, inventory invariants, lifecycle transitions, cancellation, reserve preservation/release, Critical reserve usage, increased demand during transit, expiration, and session isolation. `npm run test:stress` plans 100 supply centers, 100 shelters, and 100 volunteers through the pure planner; the API's per-session record limit remains 30. `npm run smoke:local --prefix backend` starts an ephemeral local API and runs the HTTP acceptance flow. To test a deployed API, run `node backend/cloud-smoke.mjs https://YOUR-INVOKE-URL`. Map colors, attribution, and dashed schematic routes are implemented in `frontend/src/components/MapView.jsx`.

## AWS preparation and deployment

No AWS resources are created by this project. Recommended deployment order:

1. In the chosen AWS region, set a billing alert, then create the on-demand DynamoDB table `WarmRouteSessions` with partition key `sessionId` (String) and TTL attribute `expiresAt`.
2. Create a Node.js 22 Lambda named `WarmRouteApi`, handler `index.handler`, with `TABLE_NAME=WarmRouteSessions` and `ROAD_ROUTES=false`. Add `ALLOWED_ORIGIN` after you know the Amplify domain. Give its execution role only `dynamodb:GetItem` and `dynamodb:PutItem` on this table, plus the standard CloudWatch logging policy.
3. From the project root, package the three backend modules at the ZIP root: `Compress-Archive -Path .\backend\index.mjs, .\backend\core.mjs, .\backend\service.mjs -DestinationPath .\lambda.zip -Force`. Upload it to Lambda and verify the handler setting.
4. Create an API Gateway **HTTP API** with Lambda integration, payload format 2.0, `$default` auto-deploy, and an `ANY /{proxy+}` route. Configure CORS for your Amplify origin, `content-type,x-session-id`, and GET/POST/OPTIONS. Verify `/health`, then run the HTTP smoke suite.
5. Connect the repository to Amplify Hosting. Set the app root to `frontend`, build command to `npm run build`, and artifact directory to `dist`. Set Amplify's `VITE_API_BASE_URL` to the API Gateway invoke URL and redeploy. Set Lambda's `ALLOWED_ORIGIN` to the exact Amplify HTTPS origin.
6. Verify a new browser session, shortage and surplus scenarios, competing claims, and refresh persistence. Keep road routing disabled unless you separately configure Amazon Location permissions and package the optional SDK.

Do not put AWS credentials in the app or deploy real personal data. The session token isolates demo state but is not authentication. This deployment creates billable resources; review account costs and permissions before creating them. No AWS resources have been created by this implementation.

Build the frontend with `npm run build --prefix frontend`, then connect the repository to Amplify Hosting using `frontend` as the app root and build command `npm run build`, artifact directory `dist`. Configure `VITE_API_BASE_URL` as the API Gateway URL in Amplify before building. Restrict API CORS to the production domain. Deploy manually only after reviewing AWS costs and permissions.

## Limitations

Maps use OpenStreetMap tiles and schematic dashed straight-line routes with an assumed 25 km/h time estimate; this is not road navigation. Amazon Location Routes V2 is not integrated. Sessions are isolated but unauthenticated, and the demo store is process memory locally. Production use requires verified identity and role authorization, stronger audit/idempotency behavior, operational monitoring, and a security review.
