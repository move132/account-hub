package dreamina

import dreaminasdk "account-hub/pkg/dreamina"

type (
	LoginResult    = dreaminasdk.LoginResult
	CreditResult   = dreaminasdk.CreditResult
	UpstreamClient = dreaminasdk.UpstreamClient
	ClaimStatus    = dreaminasdk.ClaimStatus
	ClaimDecision  = dreaminasdk.ClaimDecision
	AssetSummary   = dreaminasdk.AssetSummary
	AssetPage      = dreaminasdk.AssetPage
)

const (
	ClaimConfirmed       = dreaminasdk.ClaimConfirmed
	ClaimAlreadyReceived = dreaminasdk.ClaimAlreadyReceived
	ClaimRejected        = dreaminasdk.ClaimRejected
	ClaimUnconfirmed     = dreaminasdk.ClaimUnconfirmed
)
