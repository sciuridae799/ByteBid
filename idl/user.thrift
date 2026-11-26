namespace go bytebid.user

struct DemoUser {
    1: required string id
    2: required string name
    3: required string avatarBg
    4: required string avatarText
}

struct CreateUserReq {
    1: required string name (api.body="name")
}
