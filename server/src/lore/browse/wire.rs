//! The part of Lore's gRPC API that is read here, written by hand from the `.proto` files Epic publishes with 0.14.0
//! (`lore-proto/proto/lore/{model,repository,revision,storage,thin_client}/v1`, MIT). Only the fields used are here; prost
//! skips the others. A `oneof` is, on the wire, fields of which one is set: they are options side by side.

use bytes::Bytes;
use prost::Message;

/// Every call there is. All of them only read: nothing that changes a repository may ever be added.
pub mod call {
    pub const REPOSITORIES: &str = "/lore.repository.v1.RepositoryService/RepositoryList";
    pub const REPOSITORY: &str = "/lore.repository.v1.RepositoryService/RepositoryGet";
    pub const BRANCHES: &str = "/lore.revision.v1.RevisionService/BranchList";
    pub const BRANCH: &str = "/lore.revision.v1.RevisionService/BranchGet";
    pub const REVISIONS: &str = "/lore.revision.v1.RevisionService/RevisionList";
    pub const REVISION: &str = "/lore.thin_client.v1.ThinClientService/RevisionInfo";
    pub const TREE: &str = "/lore.thin_client.v1.ThinClientService/RevisionTree";
    pub const CHANGES: &str = "/lore.thin_client.v1.ThinClientService/RevisionDiff";
    pub const CONTENT: &str = "/lore.storage.v1.StorageService/Get";
}

/// A request without anything in it.
#[derive(Clone, PartialEq, Message)]
pub struct Everything {}

/// `RepositoryGetRequest`, `BranchGetRequest`.
#[derive(Clone, PartialEq, Message)]
pub struct ById {
    #[prost(bytes = "bytes", optional, tag = "1")]
    pub id: Option<Bytes>,
}

/// `RevisionInfoRequest`, `RevisionListRequest`.
#[derive(Clone, PartialEq, Message)]
pub struct BySignature {
    #[prost(bytes = "bytes", optional, tag = "2")]
    pub signature: Option<Bytes>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Repository {
    #[prost(bytes = "bytes", tag = "1")]
    pub id: Bytes,
    #[prost(string, tag = "2")]
    pub name: String,
    #[prost(string, tag = "3")]
    pub description: String,
    #[prost(bytes = "bytes", tag = "4")]
    pub default_branch_id: Bytes,
    #[prost(string, tag = "5")]
    pub default_branch_name: String,
    #[prost(string, tag = "6")]
    pub creator: String,
    /// Milliseconds.
    #[prost(uint64, tag = "7")]
    pub created: u64,
}

/// `RepositoryGetResponse`, `RepositoryListResponse`.
#[derive(Clone, PartialEq, Message)]
pub struct OneRepository {
    #[prost(message, optional, tag = "1")]
    pub repository: Option<Repository>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Branch {
    #[prost(bytes = "bytes", tag = "1")]
    pub id: Bytes,
    #[prost(string, tag = "2")]
    pub name: String,
    #[prost(string, tag = "3")]
    pub creator: String,
    #[prost(uint64, tag = "5")]
    pub created: u64,
    /// The newest revision; all zeros without any.
    #[prost(bytes = "bytes", tag = "6")]
    pub latest: Bytes,
    #[prost(bool, tag = "7")]
    pub deleted: bool,
}

/// `BranchGetResponse`, `BranchListResponse`.
#[derive(Clone, PartialEq, Message)]
pub struct OneBranch {
    #[prost(message, optional, tag = "1")]
    pub branch: Option<Branch>,
}

#[derive(Clone, PartialEq, Message)]
pub struct RevisionItem {
    #[prost(uint64, tag = "1")]
    pub number: u64,
    #[prost(bytes = "bytes", tag = "2")]
    pub signature: Bytes,
}

/// `RevisionListResponse`: newest first. It may begin with revisions newer than the one asked for.
#[derive(Clone, PartialEq, Message)]
pub struct Revisions {
    #[prost(message, repeated, tag = "1")]
    pub items: Vec<RevisionItem>,
    /// Where the next, older page begins.
    #[prost(bytes = "bytes", optional, tag = "3")]
    pub older: Option<Bytes>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Identifier {
    #[prost(bytes = "bytes", tag = "1")]
    pub branch_id: Bytes,
    #[prost(uint64, tag = "2")]
    pub number: u64,
}

#[derive(Clone, PartialEq, Message)]
pub struct Parent {
    #[prost(bytes = "bytes", tag = "1")]
    pub signature: Bytes,
}

#[derive(Clone, PartialEq, Message)]
pub struct Revision {
    #[prost(bytes = "bytes", tag = "1")]
    pub signature: Bytes,
    #[prost(message, optional, tag = "2")]
    pub identifier: Option<Identifier>,
    #[prost(string, tag = "3")]
    pub message: String,
    #[prost(uint64, tag = "4")]
    pub timestamp: u64,
    #[prost(string, tag = "5")]
    pub created_by: String,
    #[prost(string, tag = "6")]
    pub committed_by: String,
    #[prost(message, optional, tag = "8")]
    pub parent: Option<Parent>,
    #[prost(message, optional, tag = "9")]
    pub merged: Option<Parent>,
    #[prost(uint64, tag = "10")]
    pub number: u64,
}

/// `RevisionInfoResponse`.
#[derive(Clone, PartialEq, Message)]
pub struct OneRevision {
    #[prost(message, optional, tag = "1")]
    pub revision: Option<Revision>,
}

/// `RevisionTreeRequest`.
#[derive(Clone, PartialEq, Message)]
pub struct TreeRequest {
    #[prost(bytes = "bytes", optional, tag = "2")]
    pub signature: Option<Bytes>,
    #[prost(string, optional, tag = "3")]
    pub path: Option<String>,
    #[prost(uint32, optional, tag = "4")]
    pub depth: Option<u32>,
    #[prost(bool, tag = "5")]
    pub with_last_revision: bool,
}

/// Where a content is: its hash, and what it was stored as. Both are needed to read it.
#[derive(Clone, PartialEq, Eq, Hash, Message)]
pub struct Address {
    #[prost(bytes = "bytes", tag = "1")]
    pub hash: Bytes,
    #[prost(bytes = "bytes", tag = "2")]
    pub context: Bytes,
}

pub const DIRECTORY: i32 = 0;
pub const FILE: i32 = 1;

#[derive(Clone, PartialEq, Message)]
pub struct Node {
    /// From the top of the repository.
    #[prost(string, tag = "1")]
    pub path: String,
    /// [`DIRECTORY`], [`FILE`], or a link to another repository.
    #[prost(int32, tag = "2")]
    pub kind: i32,
    #[prost(message, optional, tag = "3")]
    pub address: Option<Address>,
    #[prost(uint64, tag = "4")]
    pub size: u64,
    /// Bit 0: it can be run.
    #[prost(uint64, tag = "5")]
    pub mode: u64,
    /// A [`TreeRevision::index`], 0 for none.
    #[prost(uint32, tag = "7")]
    pub last_revision: u32,
    /// A [`Partition::index`], 0 for the repository asked about.
    #[prost(uint32, tag = "8")]
    pub partition: u32,
}

/// A revision nodes after it name by `index`. Without who created it: only who committed it.
#[derive(Clone, PartialEq, Message)]
pub struct TreeRevision {
    #[prost(uint32, tag = "1")]
    pub index: u32,
    #[prost(message, optional, tag = "2")]
    pub revision: Option<Revision>,
    #[prost(uint32, tag = "3")]
    pub partition: u32,
}

/// Another repository, linked into this one, which what comes after it names by `index`.
#[derive(Clone, PartialEq, Message)]
pub struct Partition {
    #[prost(uint32, tag = "1")]
    pub index: u32,
    #[prost(bytes = "bytes", tag = "2")]
    pub id: Bytes,
}

/// `RevisionTreeResponse`. Its header (field 1) tells nothing new.
#[derive(Clone, PartialEq, Message)]
pub struct TreeItem {
    #[prost(message, optional, tag = "2")]
    pub node: Option<Node>,
    #[prost(message, optional, tag = "3")]
    pub revision: Option<TreeRevision>,
    #[prost(message, optional, tag = "4")]
    pub partition: Option<Partition>,
}

/// `RevisionDiffRequest`.
#[derive(Clone, PartialEq, Message)]
pub struct ChangesRequest {
    #[prost(bytes = "bytes", optional, tag = "2")]
    pub from: Option<Bytes>,
    #[prost(bytes = "bytes", optional, tag = "4")]
    pub to: Option<Bytes>,
}

pub const KEEP: i32 = 0;
pub const ADD: i32 = 1;
pub const DELETE: i32 = 2;
pub const MOVE: i32 = 3;
pub const COPY: i32 = 4;

/// `DiffChange`.
#[derive(Clone, PartialEq, Message)]
pub struct Change {
    #[prost(string, tag = "1")]
    pub path: String,
    /// Where it was, for a move or a copy.
    #[prost(string, tag = "2")]
    pub from: String,
    #[prost(int32, tag = "3")]
    pub action: i32,
    #[prost(int32, tag = "4")]
    pub kind: i32,
    #[prost(uint32, tag = "8")]
    pub partition: u32,
    #[prost(message, optional, tag = "10")]
    pub old: Option<Address>,
    #[prost(message, optional, tag = "11")]
    pub new: Option<Address>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Conflict {
    #[prost(message, optional, tag = "2")]
    pub to: Option<Change>,
}

/// `RevisionDiffResponse`.
#[derive(Clone, PartialEq, Message)]
pub struct ChangesItem {
    #[prost(message, optional, tag = "2")]
    pub change: Option<Change>,
    #[prost(message, optional, tag = "3")]
    pub conflict: Option<Conflict>,
    #[prost(message, optional, tag = "4")]
    pub partition: Option<Partition>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Fragment {
    #[prost(uint32, tag = "1")]
    pub flags: u32,
    #[prost(uint32, tag = "2")]
    pub size_payload: u32,
    #[prost(uint64, tag = "3")]
    pub size_content: u64,
}

#[derive(Clone, PartialEq, Message)]
pub struct ItemStatus {
    /// A gRPC code.
    #[prost(uint32, tag = "1")]
    pub code: u32,
    #[prost(string, tag = "2")]
    pub message: String,
}

/// `GetResponse`, the answer for one [`Address`]. They come in any order.
#[derive(Clone, PartialEq, Message)]
pub struct Content {
    #[prost(message, optional, tag = "1")]
    pub address: Option<Address>,
    #[prost(message, optional, tag = "2")]
    pub fragment: Option<Fragment>,
    #[prost(bytes = "bytes", tag = "3")]
    pub payload: Bytes,
    #[prost(message, optional, tag = "4")]
    pub status: Option<ItemStatus>,
}
