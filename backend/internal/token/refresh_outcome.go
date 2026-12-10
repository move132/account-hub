package token

import "account-hub/pkg/upstream"

type refreshState int

const (
	refreshFailed refreshState = iota
	refreshRejectedAccess
	refreshUnverifiedAccess
	refreshVerified
)

type refreshOutcome struct {
	state               refreshState
	credentials         RefreshResult
	email               string
	savesCredentials    bool
	rejectsStoredAccess bool
}

// A rejected access token can still carry a newly rotated session. The same
// decision drives the credential version, the recovery marker and the audit.
func decideRefresh(record Record, result RefreshResult, profile Profile, err error) refreshOutcome {
	outcome := refreshOutcome{credentials: result, email: profile.Email}
	switch {
	case err == nil:
		outcome.state = refreshVerified
		outcome.savesCredentials = true
	case result.AccessToken == "":
		outcome.state = refreshFailed
	case upstream.Code(err) == upstream.InvalidCredentials:
		outcome.state = refreshRejectedAccess
		outcome.savesCredentials = result.SessionToken != "" && result.SessionToken != record.SessionToken
		outcome.rejectsStoredAccess = result.AccessToken == record.AccessToken
	default:
		outcome.state = refreshUnverifiedAccess
		outcome.savesCredentials = true
	}
	return outcome
}
