namespace go bytebid.user

struct UserProfile {
    1: required string id
    2: required string username
    3: required string name
    4: required string role
    5: required string avatarBg
    6: required string avatarText
}

struct RegisterReq {
    1: required string username (api.body="username")
    2: required string password (api.body="password")
    3: required string name (api.body="name")
    4: optional string role (api.body="role")
}

struct LoginReq {
    1: required string username (api.body="username")
    2: required string password (api.body="password")
}

struct QuickLoginReq {
    1: required string userId (api.body="userId")
}

struct AuthResp {
    1: required string token
    2: required UserProfile user
}

struct DemoAccountsResp {
    1: required list<UserProfile> accounts
}

struct DemoUser {
    1: required string id
    2: required string name
    3: required string avatarBg
    4: required string avatarText
}

struct CreateUserReq {
    1: required string name (api.body="name")
}
